import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import net from 'node:net';
import {createNotificationQueue,deliverNotification} from '../services/notifications.mjs';
test('fila preserva falhas, deduplica formulários e reenvia sem bloquear o registro',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE leads(id INTEGER PRIMARY KEY,company TEXT);INSERT INTO leads VALUES(1,'Acme'),(2,'Outra empresa')");let clock=1000,calls=0,shouldFail=true;
 const q=await createNotificationQueue(db,{now:()=>clock,ready:()=>true,deliver:async row=>{calls++;assert.equal(row.recipient,'avisos@example.com');if(shouldFail)throw Object.assign(new Error('Credencial secreta não deve aparecer'),{code:'EAUTH'});}});
 db.prepare('UPDATE notification_settings SET enabled=1,recipient=?').run('avisos@example.com');await q.enqueue(1);await q.enqueue(1);await q.flush();assert.equal((await q.status()).recent.length,1);assert.equal((await q.status()).recent[0].status,'pending');assert.equal((await q.deliveryStatus(1)).status,'pending');assert.equal((await q.status()).recent[0].last_error,'Falha no envio: EAUTH');assert.equal(calls,1);
 await q.flush();assert.equal(calls,1);clock+=60001;shouldFail=false;await q.flush();assert.equal((await q.status()).recent[0].status,'sent');assert.equal((await q.deliveryStatus(1)).status,'sent');await q.retry(1);await q.flush();assert.equal(calls,2);
 db.prepare('UPDATE notification_settings SET enabled=0').run();await q.enqueue(2);assert.equal((await q.status()).recent.length,1);db.close();
});
test('cinco falhas interrompem repetição automática e preservam o aviso',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE leads(id INTEGER PRIMARY KEY,company TEXT);INSERT INTO leads VALUES(1,'Acme')");let clock=0;const q=await createNotificationQueue(db,{now:()=>clock,ready:()=>true,deliver:async()=>{throw Object.assign(new Error('offline'),{code:'ECONNECTION'});}});db.exec("UPDATE notification_settings SET enabled=1,recipient='avisos@example.com'");await q.enqueue(1);for(let i=0;i<5;i++){await q.flush();clock+=300001;}assert.equal((await q.status()).recent[0].status,'failed');assert.equal((await q.status()).recent[0].attempts,5);db.close();
});
test('respostas completas chegam ao destinatário configurado pelo SMTP',async()=>{
 let envelope='',message='';const sockets=new Set();
 const server=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.setEncoding('utf8');socket.write('220 localhost test SMTP\r\n');let buffer='',data=false;
  socket.on('data',chunk=>{buffer+=chunk;while(buffer.includes('\r\n')){const end=buffer.indexOf('\r\n'),line=buffer.slice(0,end);buffer=buffer.slice(end+2);if(data){if(line==='.'){data=false;socket.write('250 queued\r\n');}else message+=line+'\r\n';continue;}if(/^EHLO|^HELO/.test(line))socket.write('250 localhost\r\n');else if(/^MAIL FROM:/.test(line))socket.write('250 ok\r\n');else if(/^RCPT TO:/.test(line)){envelope=line;socket.write('250 ok\r\n');}else if(line==='DATA'){data=true;socket.write('354 send data\r\n');}else if(line==='QUIT'){socket.end('221 bye\r\n');}else socket.write('250 ok\r\n');}});
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{await deliverNotification({id:7,lead_id:42,recipient:'avisos@example.com',company:'Acme',lead:{name:'Pessoa de teste',email:'cliente@example.com',phone:'11999999999',answers:JSON.stringify({challenge:'Organizar pedidos',monthlyRevenue:0,projectDescription:'Um sistema de pedidos',goal:'Automatizar atendimento'}),ai_consent:0}},{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(server.address().port),MAIL_FROM:'EGG <sistema@example.com>',APP_URL:'https://egg.example.com'});const encodedBody=message.split('\r\n\r\n').slice(1).join('\r\n\r\n');
 const decoded=Buffer.from(encodedBody.replace(/=\r\n/g,'').replace(/=([0-9A-F]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16))),'latin1').toString('utf8');
 assert.match(decoded,/Faturamento mensal \(R\$\): 0/);
 assert.match(decoded,/Maior desafio: Organizar pedidos/);
 assert.match(decoded,/Descrição do projeto: Um sistema de pedidos/);
 assert.match(decoded,/cliente@example.com/);
 assert.match(decoded,/11999999999/);
 assert.match(envelope,/avisos@example.com/);assert.match(decoded,/Acme/);assert.match(decoded,/https:\/\/egg.example.com\/equipe/);assert.match(message,/egg-form-7/);assert.doesNotMatch(decoded,/SMTP_PASS|claim_token/);}finally{for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));}
});
