import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
test('entrada Vercel interpreta rewrite e JSON já processado, e protege o cron',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'egg-vercel-test-'));
 const code=`import http from 'node:http';import api from './api/index.mjs';const s=http.createServer(async(req,res)=>{if(req.method==='POST'){const chunks=[];for await(const chunk of req)chunks.push(chunk);req.body=JSON.parse(Buffer.concat(chunks).toString()||'{}');}await api(req,res);});s.listen(0,'127.0.0.1',()=>console.log('PORT:'+s.address().port));`;
 const child=spawn(process.execPath,['--input-type=module','-e',code],{env:{...process.env,DATABASE_URL:'',VERCEL:'',DATA_DIR:dir,SMTP_HOST:'',MAIL_FROM:'',SETUP_CODE:'vercel-entry-test',CRON_SECRET:'test-cron'},stdio:['ignore','pipe','pipe']});
 try{const port=await new Promise((resolve,reject)=>{child.stdout.on('data',b=>{const m=String(b).match(/PORT:(\d+)/);if(m)resolve(Number(m[1]));});child.once('error',reject);child.once('exit',c=>reject(new Error('Servidor encerrou '+c)));});const base=`http://127.0.0.1:${port}`;
  const config=await fetch(base+'/api/index?__egg_path=config');assert.equal(config.status,200);assert.equal((await config.json()).needsSetup,true);
  const setup=await fetch(base+'/api/index?__egg_path=setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.com',name:'Dono',password:'senha-segura-teste',setupCode:'vercel-entry-test'})});assert.equal(setup.status,200);assert.equal((await setup.json()).role,'owner');
  assert.equal((await fetch(base+'/api/index?__egg_path=cron/notifications')).status,401);assert.equal((await fetch(base+'/api/index?__egg_path=cron/notifications',{headers:{Authorization:'Bearer test-cron'}})).status,200);
 }finally{if(child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});rmSync(dir,{recursive:true,force:true});}
});
