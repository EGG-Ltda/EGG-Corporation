import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

test('a API confirma o envio somente após o SMTP aceitar, preserva falhas e não duplica reenvios',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'egg-mail-confirmation-'));
 const sockets=new Set();
 let mode='hold',acknowledge,notifyData;
 let messages=0;
 const smtp=net.createServer(socket=>{
  sockets.add(socket);
  socket.on('close',()=>sockets.delete(socket));
  socket.setEncoding('utf8');
  socket.write('220 localhost test SMTP\r\n');
  let buffer='',data=false;
  socket.on('data',chunk=>{
   buffer+=chunk;
   while(buffer.includes('\r\n')){
    const end=buffer.indexOf('\r\n');
    const line=buffer.slice(0,end);
    buffer=buffer.slice(end+2);
    if(data){
     if(line!=='.')continue;
     data=false;
     messages++;
     if(mode==='hold'){acknowledge=()=>socket.write('250 accepted\r\n');notifyData?.();}
     else socket.write(mode==='reject'?'451 temporary failure\r\n':'250 accepted\r\n');
    }else if(/^EHLO|^HELO/.test(line))socket.write('250 localhost\r\n');
    else if(line==='DATA'){data=true;socket.write('354 send data\r\n');}
    else if(line==='QUIT')socket.end('221 bye\r\n');
    else socket.write('250 ok\r\n');
   }
  });
 });
 await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
 const port=await new Promise(resolve=>{const probe=net.createServer();probe.listen(0,'127.0.0.1',()=>{const value=probe.address().port;probe.close(()=>resolve(value));});});
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,VERCEL:'',DATABASE_URL:'',DATA_DIR:folder,HOST:'127.0.0.1',PORT:String(port),OPENAI_API_KEY:'',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_USER:'',SMTP_PASS:'',MAIL_FROM:'EGG <sistema@example.com>'},stdio:['ignore','pipe','pipe']});
 const call=async(route,{method='GET',body,token}={})=>{
  const response=await fetch('http://127.0.0.1:'+port+'/api'+route,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
 };
 const token='c'.repeat(64);
 const payload={requestId:'confirmation-test-request-1',accessToken:token,name:'Teste local',company:'Empresa de teste',email:'cliente@example.com',phone:'11999999999',segment:'Serviços',presence:'Só redes sociais',goal:'Automatizar atendimento',budget:'Preciso de orientação',urgency:'Nos próximos 3 meses',challenge:'Organizar os contatos e pedidos.',contactConsent:true,aiConsent:false};
 try{
  await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('Servidor não iniciou')),10000);
   child.stdout.on('data',chunk=>{if(String(chunk).includes('egg em')){clearTimeout(timeout);resolve();}});
   child.once('error',reject);
   child.once('exit',code=>reject(Error('Servidor encerrou '+code)));
  });
  const db=new DatabaseSync(path.join(folder,'miru-crm.sqlite'));
  db.prepare('UPDATE notification_settings SET enabled=1,recipient=?').run('destino@example.com');
  db.close();
  const dataReady=new Promise(resolve=>{notifyData=resolve;});
  let settled=false;
  const posting=call('/leads',{method:'POST',body:payload}).then(result=>{settled=true;return result;});
  await dataReady;
  assert.equal(settled,false);
  acknowledge();
  const first=await posting;
  assert.equal(first.status,201);
  assert.equal(first.data.delivery.status,'sent');
  assert.ok(first.data.delivery.sentAt);
  assert.equal((await call('/leads',{method:'POST',body:payload})).data.id,first.data.id);
  assert.equal(messages,1);
  mode='reject';
  const second=await call('/leads',{method:'POST',body:{...payload,requestId:'confirmation-test-request-2'}});
  assert.equal(second.status,201);
  assert.equal(second.data.delivery.status,'pending');
  assert.equal((await call('/results/'+second.data.id+'/delivery',{method:'POST',body:{}})).status,401);
  mode='accept';
  const retried=await call('/results/'+second.data.id+'/delivery',{method:'POST',body:{},token});
  assert.equal(retried.data.delivery.status,'sent');
  const before=messages;
  assert.equal((await call('/results/'+second.data.id+'/delivery',{method:'POST',body:{},token})).data.delivery.status,'sent');
  assert.equal(messages,before);
  assert.equal((await call('/results/'+second.data.id,{token})).data.delivery.status,'sent');
 }finally{
  child.kill();
  for(const socket of sockets)socket.destroy();
  await new Promise(resolve=>smtp.close(resolve));
  await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));
  rmSync(folder,{recursive:true,force:true});
 }
});
