import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,scryptSync} from 'node:crypto';

test('diagnóstico, consulta, controle de acesso e persistência do CRM',async()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'miru-crm-test-'));
 const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});let child;
 async function start(){child=spawn(process.execPath,['server.mjs'],{env:{...process.env,DATABASE_URL:"",VERCEL:"",DATA_DIR:directory,EGG_MFA_KEY:'local-test-key',PORT:String(port),HOST:'127.0.0.1',SETUP_CODE:'test-setup-private',OPENAI_API_KEY:'',SMTP_HOST:'',MAIL_FROM:'',CONSULTATION_CHECKOUT_URL:'javascript:alert(1)',CONSULTANT_WHATSAPP:''},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{let out='';child.stdout.on('data',b=>{out+=b;if(out.includes('egg em'))resolve();});child.once('error',reject);child.once('exit',c=>reject(new Error('Servidor encerrou: '+c)));});}
 async function stop(){await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
 async function call(route,{method='GET',body,cookie='',token='',origin=''}={}){const r=await fetch(`http://127.0.0.1:${port}/api${route}`,{method,headers:{'Content-Type':'application/json',Cookie:cookie,...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const token='a'.repeat(64);const payload={requestId:'request-test-123456',accessToken:token,name:'Pessoa de teste',email:'teste@example.com',phone:'11999999999',company:'Empresa de teste',segment:'Serviços',presence:'Só redes sociais',goal:'Gerar mais contatos',budget:'R$ 1 mil a R$ 3 mil',urgency:'Agora, nas próximas semanas',challenge:'Quero organizar a captação de clientes.',contactConsent:true,aiConsent:false};
 try{
  await start();assert.equal((await call('/leads')).status,401);assert.equal((await call('/config')).data.checkoutUrl,null);
  assert.equal((await call('/setup',{method:'POST',body:{}})).status,503);
  const db=new DatabaseSync(path.join(directory,'miru-crm.sqlite'));
  db.prepare("INSERT INTO consultants(name,email,password,role) VALUES(?,?,?,'owner')").run('Consultor','admin@example.com','salt:'+scryptSync('senha-bem-segura','salt',64).toString('hex'));
  db.close();
  const admin=await call('/login',{method:'POST',body:{email:'admin@example.com',password:'senha-bem-segura'}});assert.equal(admin.status,200);assert.ok(admin.cookie);assert.equal((await call('/config')).data.needsSetup,false);
  assert.equal(admin.data.role,'owner');
  const created=await call('/team',{cookie:admin.cookie,method:'POST',body:{name:'Equipe',email:'equipe@example.com',password:'senha-equipe-segura',role:'member'}});assert.equal(created.status,201);
  assert.equal((await call('/team',{cookie:admin.cookie,method:'POST',body:{name:'Outra pessoa',email:'equipe@example.com',password:'senha-equipe-segura',role:'member'}})).status,409);
  const activate={invite:created.data.invite,email:'equipe@example.com',name:'Equipe',username:'equipe',password:'senha-equipe-segura'};
  assert.equal((await call('/team/activate',{method:'POST',body:{...activate,email:'errado@example.com'}})).status,403);
  assert.equal((await call('/team/activate',{method:'POST',body:activate})).status,201);
  assert.equal((await call('/team/activate',{method:'POST',body:activate})).status,403);
  const member=await call('/login',{method:'POST',body:{identifier:'equipe',password:activate.password}});assert.equal(member.data.role,'member');assert.equal((await call('/team',{cookie:member.cookie})).status,200);
  assert.equal((await call('/notifications',{cookie:member.cookie})).status,200);
  assert.equal((await call('/team',{cookie:member.cookie,method:'POST',body:{name:'Intruso',email:'intruso@example.com',password:'senha-equipe-segura',role:'admin'}})).status,403);
  assert.equal((await call('/team/'+admin.data.id,{cookie:admin.cookie,method:'PATCH',body:{role:'member',active:false}})).status,403);
  assert.equal((await call('/notifications',{cookie:admin.cookie,method:'PUT',body:{enabled:true,recipient:'invalido'}})).status,400);
  assert.equal((await call('/notifications',{cookie:admin.cookie,method:'PUT',body:{enabled:true,recipient:'avisos@example.com'}})).status,200);
  assert.equal((await call('/setup',{method:'POST',body:{email:'outro@example.com',password:'outra-senha-segura'}})).status,409);
  assert.equal((await call('/leads',{method:'POST',body:{...payload,contactConsent:false}})).status,400);
  assert.equal((await call('/leads',{method:'POST',body:{...payload,goal:'inválido'}})).status,400);
  assert.equal((await call('/leads',{method:'POST',origin:'https://malicioso.example',body:payload})).status,403);
  assert.equal((await call('/leads',{method:'POST',body:{...payload,projectConversion:120}})).status,400);
  const result=await call('/leads',{method:'POST',body:{...payload,monthlyRevenue:20000,fixedCosts:8000,variableCostPercent:40,currentMarketingSpend:1000,averageTicket:200,projectInvestment:3000,monthlyProjectCost:500,projectLeads:100,projectConversion:10,horizon:6,offer:'Serviço de teste',audience:'Empresas locais'}});assert.equal(result.status,201);assert.equal(result.data.diagnosis.source,'initial');assert.equal(result.data.diagnosis.service,'Site e presença digital');assert.equal(result.data.diagnosis.insights.scenarios[1].netResultCents,120000);const id=result.data.id;
  assert.equal((await call('/leads',{method:'POST',body:payload})).data.id,id);assert.equal((await call('/results/'+id)).status,401);assert.equal((await call('/results/'+id,{token:'b'.repeat(64)})).status,404);assert.equal((await call('/results/'+id,{token})).status,200);
  const profile = await call('/account', {cookie:member.cookie, method:'PATCH', body:{name:'Novo nome',email:'novo@example.com',currentPassword:'senha-equipe-segura'}});
  assert.equal(profile.status,200);
  assert.equal(profile.data.email,'novo@example.com');
  assert.equal(profile.data.role,'member');
  assert.equal((await call('/team/'+created.data.id,{cookie:member.cookie,method:'PATCH',body:{active:false}})).status,403);
  const notificationState=await call('/notifications',{cookie:admin.cookie});assert.equal(notificationState.data.recent.length,1);assert.equal(notificationState.data.recent[0].recipient,'avisos@example.com');assert.equal(notificationState.data.recent[0].status,'pending');
  assert.equal((await call('/leads',{cookie:member.cookie})).status,200);
  assert.equal((await call('/team/'+created.data.id,{cookie:admin.cookie,method:'PATCH',body:{role:'member',active:false}})).status,200);
  assert.equal((await call('/me',{cookie:member.cookie})).status,401);
  assert.equal((await call('/login',{method:'POST',body:{email:'equipe@example.com',password:'senha-equipe-segura'}})).status,401);
  await call('/team/'+created.data.id,{cookie:admin.cookie,method:'PATCH',body:{role:'member',active:true,password:'senha-equipe-nova'}});
  const activeMember=await call('/login',{method:'POST',body:{identifier:'equipe',password:'senha-equipe-nova'}});assert.equal(activeMember.status,200);
  assert.equal((await call('/account/password',{cookie:activeMember.cookie,method:'POST',body:{currentPassword:'incorreta',password:'senha-mudada-123'}})).status,403);
  assert.equal((await call('/account/password',{cookie:activeMember.cookie,method:'POST',body:{currentPassword:'senha-equipe-nova',password:'senha-mudada-123'}})).status,200);
  const mfa = (action,code) => call('/account/mfa',{cookie:activeMember.cookie,method:'POST',body:{action,code,currentPassword:'senha-mudada-123'}});
  const factor=await mfa('start');
  assert.equal(factor.status,200);
  const bits=Array.from(factor.data.secret,ch=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5,'0')).join('');
  const secret=Buffer.from(bits.match(/.{8}/g).map(chunk=>parseInt(chunk,2)));
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const mac=createHmac('sha1',secret).update(counter).digest();
  const code=String((mac.readUInt32BE(mac.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
  const enabled=await mfa('enable',code);
  assert.equal(enabled.status,200);
  const signIn = code => call('/login',{method:'POST',body:{identifier:'equipe',password:'senha-mudada-123',code}});
  const challenge=await signIn();
  assert.equal(challenge.status,202);
  assert.equal(challenge.cookie,undefined);
  assert.equal((await signIn(code)).status,422);
  assert.equal((await signIn(enabled.data.recoveryCode)).status,200);
  assert.equal((await signIn(enabled.data.recoveryCode)).status,422);
  const booked=await call(`/results/${id}/consultation`,{method:'POST',body:{},token});assert.equal(booked.data.consultation.payment,'Pendente');assert.equal(booked.data.consultation.status,'Solicitada');assert.equal((await call(`/results/${id}/consultation`,{method:'POST',body:{},token})).data.consultation.id,booked.data.consultation.id);
  const all=await call('/leads',{cookie:admin.cookie});assert.equal(all.data.leads.length,1);assert.equal(all.data.leads[0].access_hash,undefined);
  assert.equal((await call('/leads/'+id,{method:'PATCH',body:{stage:'Fechado',notes:'Conversa realizada.'}})).status,401);
  assert.equal((await call('/leads/'+id,{cookie:admin.cookie,method:'PATCH',body:{stage:'Em contato',notes:'Conversa realizada.'}})).status,200);
  assert.equal((await call('/consultations/'+booked.data.consultation.id,{cookie:admin.cookie,method:'PATCH',body:{status:'Agendada',payment:'Confirmado manualmente'}})).status,200);
  await stop();await start();const persisted=await call('/leads',{cookie:admin.cookie});assert.equal(persisted.data.leads[0].stage,'Em contato');assert.equal(persisted.data.leads[0].consultation.payment,'Confirmado manualmente');
  assert.equal((await call('/notifications',{cookie:admin.cookie})).data.settings.recipient,'avisos@example.com');
  await call('/logout',{cookie:admin.cookie,method:'POST',body:{}});assert.equal((await call('/leads',{cookie:admin.cookie})).status,401);
  assert.equal((await call('/login',{method:'POST',body:{email:'admin@example.com',password:'senha-bem-segura'}})).status,200);
 }finally{if(child?.exitCode===null)await stop();rmSync(directory,{recursive:true,force:true});}
});

test('conta legada é migrada para proprietária sem perder o acesso',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'egg-migration-'));const database=new DatabaseSync(path.join(dir,'miru-crm.sqlite'));database.exec('CREATE TABLE consultants(id INTEGER PRIMARY KEY,name TEXT,email TEXT UNIQUE,password TEXT)');database.prepare('INSERT INTO consultants VALUES(1,?,?,?)').run('Dono original','dono@example.com','salt:'+scryptSync('senha-original-segura','salt',64).toString('hex'));database.close();
 const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,DATABASE_URL:"",VERCEL:"",DATA_DIR:dir,PORT:String(port),HOST:'127.0.0.1',SMTP_HOST:'',MAIL_FROM:''},stdio:['ignore','pipe','pipe']});
 try{await new Promise((resolve,reject)=>{child.stdout.on('data',b=>{if(String(b).includes('egg em'))resolve();});child.once('error',reject);child.once('exit',c=>reject(new Error('Servidor encerrou '+c)));});const response=await fetch(`http://127.0.0.1:${port}/api/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'dono@example.com',password:'senha-original-segura'})});assert.equal(response.status,200);assert.equal((await response.json()).role,'owner');}finally{if(child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});rmSync(dir,{recursive:true,force:true});}
});
