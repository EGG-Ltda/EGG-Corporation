import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initialDiagnosis, analyzeWithAI } from './services/diagnosis.mjs';
import { collectBusinessData } from './services/insights.mjs';
import { createNotificationQueue, deliverNotification, smtpReady } from './services/notifications.mjs';
import {createDatabase} from './services/database.mjs';
import {masterSignupConfig, beginMasterSignup, verifyMasterSignup} from './services/master-signup.mjs';
import {newFactor, matchFactor, recoveryHash} from './services/team-mfa.mjs';
import {waitUntil} from '@vercel/functions';
const root=path.dirname(fileURLToPath(import.meta.url));
const db=await createDatabase();
if(db.kind==='sqlite'){
(await db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS consultants(id INTEGER PRIMARY KEY,name TEXT,email TEXT UNIQUE,password TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES consultants(id),expires INTEGER);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY,request_id TEXT UNIQUE,access_hash TEXT,name TEXT,email TEXT,phone TEXT,company TEXT,answers TEXT,diagnosis TEXT,stage TEXT DEFAULT 'Novo',notes TEXT DEFAULT '',ai_consent INTEGER,created_at TEXT);
CREATE TABLE IF NOT EXISTS consultations(id INTEGER PRIMARY KEY,lead_id INTEGER REFERENCES leads(id),status TEXT DEFAULT 'Solicitada',payment TEXT DEFAULT 'Pendente',created_at TEXT,UNIQUE(lead_id));`));
const accountColumns=(await db.prepare('PRAGMA table_info(consultants)').all()).map(c=>c.name);
if(!accountColumns.includes('role')){(await db.exec("ALTER TABLE consultants ADD COLUMN role TEXT NOT NULL DEFAULT 'member'; UPDATE consultants SET role='owner' WHERE id=(SELECT MIN(id) FROM consultants)"));}
if(!accountColumns.includes('active'))(await db.exec('ALTER TABLE consultants ADD COLUMN active INTEGER NOT NULL DEFAULT 1'));
const teamColumns = {username:'TEXT', invite_hash:'TEXT', invite_expires:'INTEGER', mfa_pending:'TEXT', mfa_secret:'TEXT', mfa_step:'INTEGER NOT NULL DEFAULT -1', recovery_hash:'TEXT'};
for (const [column, type] of Object.entries(teamColumns)) {
  if (!accountColumns.includes(column)) await db.exec('ALTER TABLE consultants ADD COLUMN '+column+' '+type);
}
await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS egg_consultant_username ON consultants(username)');
await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS egg_single_owner ON consultants(role) WHERE role='owner'");
}
const notifications=await createNotificationQueue(db);
function flushNotifications(){const task=notifications.flush().catch(()=>console.warn('Não foi possível processar a fila de avisos.'));if(process.env.VERCEL)waitUntil(task);return task;}
if(!process.env.VERCEL){setInterval(flushNotifications,15000).unref();void flushNotifications();}
const isMaster = user => user.role === 'owner';
function requireMaster(user) { if (!isMaster(user)) fail('Apenas a conta Master pode fazer esta alteração.', 403); }
function emailAddress(value){const email=text(value,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('E-mail inválido.');return email;}
function passwordValue(value){const password=text(value,200);if(password.length<10)fail('Use uma senha com pelo menos 10 caracteres.');return password;}
function usernameValue(value) {
  const username = text(value,40).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)) fail('Use de 3 a 40 caracteres no usuário, com letras, números, ponto, hífen ou sublinhado.');
  return username;
}
const passwordMatches = (password, stored) => timingSafeEqual(Buffer.from(hash(password, stored.split(':')[0])), Buffer.from(stored));
function accountProfile(user) {
  return {id:user.id, name:user.name, email:user.email, username:user.username, role:user.role, mfaEnabled:!!user.mfa_secret};
}
const stages=['Novo','Em contato','Consulta agendada','Proposta enviada','Fechado','Arquivado'];
const hash=(p,s=randomBytes(16).toString('hex'))=>s+':'+scryptSync(p,s,64).toString('hex');
const digest=s=>createHash('sha256').update(s).digest('hex');
async function needsSetup(){return Number((await db.prepare('SELECT COUNT(*) AS n FROM consultants').get()).n)===0;}
const limits=new Map();
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function text(value,max=200,optional=false){if(optional&&(value===undefined||value===''))return '';if(typeof value!=='string'||!value.trim()||value.length>max)fail('Confira os campos preenchidos.');return value.trim();}
async function body(req){let parsed;if(req.body!==undefined){if(Buffer.isBuffer(req.body)||typeof req.body==='string'){try{parsed=JSON.parse(String(req.body));}catch{fail('JSON inválido.');}}else parsed=req.body;if(JSON.stringify(parsed).length>24000)fail('Requisição muito grande.',413);}else{const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>72000)fail('Requisição muito grande.',413);chunks.push(c);}try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{fail('JSON inválido.');}}if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('Objeto JSON inválido.');return parsed;}
async function rate(key,max,ms=900000){const now=Date.now();if(db.kind==='postgres'){const row=await db.prepare('INSERT INTO rate_limits(key,window_start,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_start<? THEN 1 ELSE rate_limits.count+1 END,window_start=CASE WHEN rate_limits.window_start<? THEN ? ELSE rate_limits.window_start END RETURNING count').get(key,now,now-ms,now-ms,now);if(row.count>max)fail('Muitas tentativas. Aguarde alguns minutos.',429);return;}let v=limits.get(key);if(!v||now-v.at>ms){v={at:now,n:0};limits.set(key,v);}if(++v.n>max)fail('Muitas tentativas. Aguarde alguns minutos.',429);if(limits.size>10000)for(const [k,v]of limits)if(now-v.at>ms)limits.delete(k);}
function safeURL(value){try{const u=new URL(value);return u.protocol==='https:'?u.href:null;}catch{return null;}}
function config(){const cents=Number(process.env.CONSULTATION_PRICE_CENTS);return {whatsappNumber:/^\d{10,15}$/.test(process.env.CONSULTANT_WHATSAPP||'')?process.env.CONSULTANT_WHATSAPP:null,checkoutUrl:safeURL(process.env.CONSULTATION_CHECKOUT_URL),priceCents:Number.isSafeInteger(cents)&&cents>0&&cents<100000000?cents:null,durationMinutes:45,aiEnabled:!!process.env.OPENAI_API_KEY};}
async function leadResult(l){return {id:l.id,name:l.name,company:l.company,diagnosis:JSON.parse(l.diagnosis),delivery:await notifications.deliveryStatus(l.id),consultation:(await db.prepare('SELECT id,status,payment,created_at FROM consultations WHERE lead_id=?').get(l.id))||null};}
async function owner(req,id){const token=(req.headers.authorization||'').replace(/^Bearer /,'');if(!/^[a-f0-9]{64}$/.test(token))fail('Acesso ao diagnóstico inválido.',401);const l=(await db.prepare('SELECT * FROM leads WHERE id=? AND access_hash=?').get(id,digest(token)));if(!l)fail('Diagnóstico não encontrado.',404);return l;}
export const handler=async(req,res)=>{
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
  const route=new URL(req.url,'http://localhost').pathname;
  if(route==='/api/cron/notifications'&&req.method==='GET'){const secret=process.env.CRON_SECRET;if(!secret||digest(req.headers.authorization||'')!==digest('Bearer '+secret))fail('Não autorizado.',401);await notifications.flush();await db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());if(db.kind==='postgres')await db.prepare('DELETE FROM rate_limits WHERE window_start<?').run(Date.now()-86400000);return send({ok:true});}
  if(!route.startsWith('/api/')){if(req.method!=='GET')fail('Não encontrado.',404);const files={'/':'index.html','/consultor':'index.html','/equipe':'index.html','/app.js':'app.js','/style.css':'style.css','/logo.png':'logo.png','/egg.svg':'egg.svg','/landing.css':'landing.css','/simulator.js':'simulator.js','/bricolage-700.ttf':'bricolage-700.ttf','/bricolage-800.ttf':'bricolage-800.ttf','/instrument-400.ttf':'instrument-400.ttf','/instrument-600.ttf':'instrument-600.ttf','/bricolagegrotesque-license.txt':'bricolagegrotesque-license.txt','/instrumentsans-license.txt':'instrumentsans-license.txt'};if(!files[route])fail('Não encontrado.',404);const file=files[route];res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8'})[path.extname(file)]);return res.end(readFileSync(path.join(root,'public',file)));}
  if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)fail('Origem não permitida.',403);
  if(!['GET','HEAD'].includes(req.method)&&!/^application\/json\b/.test(req.headers['content-type']||''))fail('Use application/json.',415);
  if(route==='/api/config'&&req.method==='GET')return send({...config(),needsSetup:await needsSetup(),masterSignupAvailable:!!masterSignupConfig()});
  if (req.method === 'POST' && ['/api/setup', '/api/setup/confirm'].includes(route)) {
    if (!await needsSetup()) fail('A conta Master já existe. Entre com seu e-mail e sua senha.', 409);
    const setup = masterSignupConfig();
    if (!setup) fail('A criação da conta Master ainda não está disponível neste ambiente.', 503);
    const data = await body(req);
    if (route === '/api/setup') {
      const email = emailAddress(data.email);
      if (email !== setup.email) fail('Use o e-mail autorizado para criar a conta Master.', 403);
      await rate('master-email:' + email, 3, 3600000);
      const profile = {name:text(data.name,80), email, passwordHash:hash(passwordValue(data.password))};
      const cookie = await beginMasterSignup(setup, profile);
      if (!cookie) fail('Não foi possível enviar a confirmação. Confira a configuração de e-mail do Supabase.', 502);
      res.setHeader('Set-Cookie', cookie);
      return send({confirmationRequired:true},202);
    }
    await rate('master-confirm:' + setup.email, 15, 900000);
    const profile = await verifyMasterSignup(setup, req.headers.cookie, text(data.code,512));
    if (!profile) fail('O link é inválido, expirou ou foi aberto em outro navegador. Inicie o cadastro novamente.', 400);
    const created = await db.prepare("INSERT OR IGNORE INTO consultants(name,email,password,role) SELECT ?,?,?,'owner' WHERE NOT EXISTS (SELECT 1 FROM consultants)").run(profile.name,profile.email,profile.passwordHash);
    res.setHeader('Set-Cookie', profile.clearCookie);
    if (!created.changes) fail('A conta Master já existe. Entre com seu e-mail e sua senha.',409);
    return send({ok:true},201);
  }
  if (route === '/api/team/activate' && req.method === 'POST') {
    const b = await body(req);
    if (!/^[a-f0-9]{64}$/.test(b.invite || '')) fail('Convite inválido ou expirado.', 403);
    const invite = digest(b.invite);
    await rate('team-activate:' + invite, 12);
    const email = emailAddress(b.email);
    const username = usernameValue(b.username);
    const name = text(b.name,80);
    const password = hash(passwordValue(b.password));
    let result;
    try {
      result = await db.prepare('UPDATE consultants SET name=?, username=?, password=?, invite_hash=NULL, invite_expires=NULL WHERE email=? AND invite_hash=? AND invite_expires>? AND active=1 AND role=?')
        .run(name, username, password, email, invite, Date.now(), 'member');
    } catch (error) {
      if (error.code === '23505' || /UNIQUE constraint failed: consultants.username/.test(error.message)) fail('Este usuário já está em uso.',409);
      throw error;
    }
    if (!result.changes) fail('Convite inválido, expirado ou associado a outro e-mail.',403);
    return send({ok:true},201);
  }
  if (route === '/api/login' && req.method === 'POST') {
    await rate('auth:'+(process.env.VERCEL?String(req.headers['x-forwarded-for']||'unknown').split(',')[0]:(req.socket?.remoteAddress||'local')),20);
    const b = await body(req);
    const identifier = text(b.identifier ?? b.email,254).toLowerCase();
    const password = text(b.password,200);
    const user = await db.prepare('SELECT * FROM consultants WHERE username=? OR (username IS NULL AND email=?)').get(identifier,identifier);
    if (!user || !user.active || user.invite_hash || !passwordMatches(password,user.password)) fail('Usuário ou senha incorretos.',401);
    if (user.mfa_secret && !b.code) return send({mfaRequired:true},202);
    const token = randomBytes(32).toString('hex');
    await db.transaction(async () => {
      const locked = await db.prepare('UPDATE consultants SET password=password WHERE id=? AND password=? AND active=1 AND invite_hash IS NULL').run(user.id,user.password);
      if (!locked.changes) fail('Seu acesso mudou. Tente novamente.',409);
      const current = await db.prepare('SELECT mfa_secret,mfa_step,recovery_hash FROM consultants WHERE id=?').get(user.id);
      if (current.mfa_secret) {
        await rate('mfa-login:'+user.id,8);
        const code = typeof b.code === 'string' && b.code.length <= 32 ? b.code.trim() : '';
        const step = matchFactor(current.mfa_secret,code);
        if (step !== null && step > Number(current.mfa_step)) {
          await db.prepare('UPDATE consultants SET mfa_step=? WHERE id=?').run(step,user.id);
        } else if (current.recovery_hash && recoveryHash(code) === current.recovery_hash) {
          await db.prepare('UPDATE consultants SET recovery_hash=NULL WHERE id=?').run(user.id);
        } else return;
      }
      await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(token,user.id,Date.now()+86400000);
      user.mfa_secret = current.mfa_secret;
      user.signedIn = true;
    });
    if (!user.signedIn) fail('Código de verificação inválido ou já usado.',422);
    res.setHeader('Set-Cookie','miru_crm='+token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400'+((process.env.VERCEL||process.env.COOKIE_SECURE==='true')?'; Secure':''));
    return send(accountProfile(user));
  }
  if(route==='/api/leads'&&req.method==='POST'){
   await rate('intake:'+(process.env.VERCEL?String(req.headers['x-forwarded-for']||'unknown').split(',')[0]:(req.socket?.remoteAddress||'local')),12,3600000);const b=await body(req);if(b.websiteTrap)fail('Não foi possível enviar.');if(b.contactConsent!==true)fail('Autorize o contato para continuar.');
   const name=text(b.name,100),email=text(b.email,254).toLowerCase(),phone=text(b.phone,30).replace(/\D/g,''),company=text(b.company,120),requestId=text(b.requestId,64);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^\d{10,15}$/.test(phone))fail('Confira seu e-mail e WhatsApp com DDD.');if(!/^[a-f0-9]{64}$/.test(b.accessToken||'')||!/^[\w-]{16,64}$/.test(requestId))fail('Identificador inválido. Atualize a página.');
   const existing=(await db.prepare('SELECT * FROM leads WHERE request_id=?').get(requestId));if(existing){if(existing.access_hash!==digest(b.accessToken))fail('Solicitação já utilizada.',409);return send(await leadResult(existing));}
   const allowed={segment:['Serviços','Comércio','Indústria','Profissional autônomo','Outro'],presence:['Só redes sociais','Site desatualizado','Site e redes sociais','Ainda não tenho presença digital'],goal:['Gerar mais contatos','Vender mais online','Automatizar atendimento','Melhorar minha marca'],budget:['Até R$ 1 mil','R$ 1 mil a R$ 3 mil','R$ 3 mil a R$ 8 mil','Acima de R$ 8 mil','Preciso de orientação'],urgency:['Agora, nas próximas semanas','Nos próximos 3 meses','Estou explorando possibilidades']};const answers={};for(const [k,values]of Object.entries(allowed)){if(!values.includes(b[k]))fail('Responda todas as etapas do diagnóstico.');answers[k]=b[k];}answers.challenge=text(b.challenge,2000);answers.company=company;
   try{Object.assign(answers,collectBusinessData(b));}catch(e){fail(e.message);}
   const id=await db.transaction(async()=>{const r=await db.prepare('INSERT OR IGNORE INTO leads(request_id,access_hash,name,email,phone,company,answers,diagnosis,ai_consent,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(requestId,digest(b.accessToken),name,email,phone,company,JSON.stringify(answers),JSON.stringify(initialDiagnosis(answers)),b.aiConsent===true?1:0,new Date().toISOString());if(!r.changes){const old=await db.prepare('SELECT id,access_hash FROM leads WHERE request_id=?').get(requestId);if(old.access_hash!==digest(b.accessToken))fail('Solicitação já utilizada.',409);return old.id;}const leadId=Number(r.lastInsertRowid);await notifications.enqueue(leadId);return leadId;});await notifications.flush({leadId:id,batchSize:1});
   if(b.aiConsent===true&&process.env.OPENAI_API_KEY){try{const ai=await analyzeWithAI(answers);(await db.prepare('UPDATE leads SET diagnosis=? WHERE id=?').run(JSON.stringify(ai),id));}catch{console.warn('Análise de IA indisponível; diagnóstico inicial preservado.');}}
   return send(await leadResult((await db.prepare('SELECT * FROM leads WHERE id=?').get(id))),201);
  }
  const resultMatch=route.match(/^\/api\/results\/(\d+)$/);if(resultMatch&&req.method==='GET')return send(await leadResult(await owner(req,Number(resultMatch[1]))));
  const deliveryMatch = route.match(/^\/api\/results\/(\d+)\/delivery$/);
  if (deliveryMatch && req.method === 'POST') {
    const lead = await owner(req,Number(deliveryMatch[1]));
    await rate('delivery-retry:'+lead.id,3,60000);
    return send({delivery:await notifications.retry(lead.id)});
  }
  const bookingMatch=route.match(/^\/api\/results\/(\d+)\/consultation$/);if(bookingMatch&&req.method==='POST'){const l=await owner(req,Number(bookingMatch[1]));(await db.prepare('INSERT OR IGNORE INTO consultations(lead_id,created_at) VALUES(?,?)').run(l.id,new Date().toISOString()));return send({consultation:(await leadResult(l)).consultation,...config()});}
  const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('miru_crm='))?.split('=')[1];const user=(await db.prepare('SELECT consultants.id,name,email,role,username,mfa_secret FROM sessions JOIN consultants ON consultants.id=sessions.user_id WHERE token=? AND expires>? AND active=1').get(cookie||'',Date.now()));if(!user)fail('Entre na área da equipe.',401);
  if(route==='/api/me'&&req.method==='GET')return send(accountProfile(user));
  if (route === '/api/account/mfa' && req.method === 'POST') {
    await rate('mfa-settings:'+user.id,10);
    const b = await body(req);
    const stored = await db.prepare('SELECT * FROM consultants WHERE id=?').get(user.id);
    if (!passwordMatches(text(b.currentPassword,200),stored.password)) fail('Senha atual incorreta.',403);
    if (b.action === 'start') {
      const factor = newFactor();
      const result = await db.prepare('UPDATE consultants SET mfa_pending=? WHERE id=? AND password=? AND active=1 AND mfa_secret IS NULL').run(factor.stored,user.id,stored.password);
      if (!result.changes) fail('Já existe um autenticador ativo ou a conta mudou.',409);
      return send({secret:factor.secret});
    }
    if (b.action === 'enable' && stored.mfa_pending) {
      const step = matchFactor(stored.mfa_pending,b.code);
      if (step === null) fail('Código de verificação inválido.',422);
      const recoveryCode = randomBytes(12).toString('hex');
      await db.transaction(async () => {
        const result = await db.prepare('UPDATE consultants SET mfa_secret=mfa_pending,mfa_pending=NULL,mfa_step=?,recovery_hash=? WHERE id=? AND mfa_pending=? AND password=? AND active=1 AND mfa_secret IS NULL').run(step,recoveryHash(recoveryCode),user.id,stored.mfa_pending,stored.password);
        if (!result.changes) fail('A configuração mudou. Inicie novamente.',409);
        await db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(user.id,cookie);
      });
      return send({mfaEnabled:true,recoveryCode});
    }
    if (b.action === 'disable' && stored.mfa_secret) {
      const code = text(b.code,32);
      const step = matchFactor(stored.mfa_secret,code);
      const validRecovery = stored.recovery_hash && recoveryHash(code) === stored.recovery_hash;
      if ((step === null || step <= Number(stored.mfa_step)) && !validRecovery) fail('Código de verificação inválido ou já usado.',422);
      await db.transaction(async () => {
        const result = await db.prepare('UPDATE consultants SET mfa_secret=NULL,mfa_pending=NULL,recovery_hash=NULL,mfa_step=-1 WHERE id=? AND password=? AND mfa_secret=? AND mfa_step=? AND COALESCE(recovery_hash,?)=? AND active=1')
          .run(user.id,stored.password,stored.mfa_secret,stored.mfa_step,'',stored.recovery_hash || '');
        if (!result.changes) fail('A configuração mudou. Tente novamente.',409);
        await db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(user.id,cookie);
      });
      return send({mfaEnabled:false});
    }
    fail('Confira o estado do autenticador.',409);
  }
  if(route==='/api/logout'&&req.method==='POST'){(await db.prepare('DELETE FROM sessions WHERE token=?').run(cookie));res.setHeader('Set-Cookie','miru_crm=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');return send({ok:true});}
  if (route === '/api/account' && req.method === 'PATCH') {
    await rate('password:' + user.id, 10);
    const b = await body(req);
    const name = text(b.name, 80);
    const email = emailAddress(b.email);
    const currentPassword = text(b.currentPassword, 200);
    const username = b.username ? usernameValue(b.username) : user.username;
    const nextPassword = b.password ? hash(passwordValue(b.password)) : null;
    await db.transaction(async () => {
      const stored = await db.prepare('SELECT password FROM consultants WHERE id=?').get(user.id);
      if (!stored || !timingSafeEqual(Buffer.from(hash(currentPassword, stored.password.split(':')[0])), Buffer.from(stored.password))) {
        fail('Senha atual incorreta.', 403);
      }
      const other = await db.prepare('SELECT id FROM consultants WHERE email=? AND id<>?').get(email, user.id);
      if (other) fail('Este e-mail já está cadastrado.', 409);
      const duplicate = username && await db.prepare('SELECT id FROM consultants WHERE username=? AND id<>?').get(username,user.id);
      if (duplicate) fail('Este usuário já está em uso.',409);
      const update = await db.prepare('UPDATE consultants SET name=?,email=?,username=?,password=COALESCE(?,password) WHERE id=? AND password=? AND active=1')
        .run(name, email, username ?? null, nextPassword, user.id, stored.password);
      if (!update.changes) fail('Seu acesso mudou. Entre novamente para editar sua conta.', 409);
      if (nextPassword || email !== user.email || username !== user.username) {
        await db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(user.id, cookie);
      }
    });
    return send(accountProfile({...user, name, email, username}));
  }
  if(route==='/api/account/password'&&req.method==='POST'){await rate('password:'+user.id,10);const b=await body(req),stored=(await db.prepare('SELECT password FROM consultants WHERE id=?').get(user.id)).password;const current=text(b.currentPassword,200);if(!timingSafeEqual(Buffer.from(hash(current,stored.split(':')[0])),Buffer.from(stored)))fail('Senha atual incorreta.',403);(await db.prepare('UPDATE consultants SET password=? WHERE id=?').run(hash(passwordValue(b.password)),user.id));(await db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(user.id,cookie));return send({ok:true});}
  if(route==='/api/team'&&req.method==='GET'){return send({users:(await db.prepare('SELECT id,name,email,role,active,CASE WHEN invite_hash IS NULL THEN 0 ELSE 1 END AS pending FROM consultants ORDER BY id').all())});}
  if (route === '/api/team' && req.method === 'POST') {
    requireMaster(user);
    const b = await body(req);
    const email = emailAddress(b.email);
    const invite = randomBytes(32).toString('hex');
    const expires = Date.now()+7*86400000;
    if (b.renew === true) {
      const renewed = await db.prepare('UPDATE consultants SET invite_hash=?,invite_expires=? WHERE email=? AND invite_hash IS NOT NULL AND active=1 AND role=?')
        .run(digest(invite),expires,email,'member');
      if (!renewed.changes) fail('Convite pendente ativo não encontrado.',404);
      return send({invite},201);
    }
    const created = await db.prepare("INSERT OR IGNORE INTO consultants(name,email,password,role,invite_hash,invite_expires) VALUES(?,?,?,'member',?,?)")
      .run(email,email,hash(randomBytes(32).toString('hex')),digest(invite),expires);
    if (!created.changes) fail('Este e-mail já está cadastrado.',409);
    return send({id:Number(created.lastInsertRowid),invite},201);
  }
  const teamMatch=route.match(/^\/api\/team\/(\d+)$/);
  if(teamMatch&&req.method==='PATCH'){requireMaster(user);const id=Number(teamMatch[1]),b=await body(req),target=(await db.prepare('SELECT id,role FROM consultants WHERE id=?').get(id));if(!target)fail('Usuário não encontrado.',404);if(target.role==='owner')fail('O acesso do proprietário é protegido. Use Minha conta para trocar sua senha.',403);if(id===user.id)fail('Você não pode alterar seu próprio acesso nesta tela.');if(typeof b.active!=='boolean')fail('Permissão inválida.');let password;if(b.password)password=hash(passwordValue(b.password));(await db.prepare('UPDATE consultants SET active=?,password=COALESCE(?,password) WHERE id=?').run(b.active?1:0,password||null,id));(await db.prepare('DELETE FROM sessions WHERE user_id=?').run(id));return send({ok:true});}
  if(route==='/api/notifications'&&req.method==='GET'){return send(await notifications.status());}
  if(route==='/api/notifications'&&req.method==='PUT'){requireMaster(user);const b=await body(req);if(typeof b.enabled!=='boolean')fail('Configuração inválida.');const recipient=b.recipient?emailAddress(b.recipient):'';if(b.enabled&&!recipient)fail('Informe a caixa de entrada que receberá os avisos.');(await db.prepare('UPDATE notification_settings SET recipient=?,enabled=? WHERE id=1').run(recipient,b.enabled?1:0));if(recipient)(await db.prepare("UPDATE email_notifications SET recipient=? WHERE status='pending'").run(recipient));flushNotifications();return send(await notifications.status());}
  if(route==='/api/notifications/test'&&req.method==='POST'){requireMaster(user);await rate('mail-test:'+user.id,3,60000);const s=await notifications.getSettings();if(!s.recipient)fail('Salve o e-mail de destino antes de testar.');if(!smtpReady())fail('Configure SMTP_HOST e MAIL_FROM no servidor para habilitar o envio.',503);try{await deliverNotification({id:'test-'+randomBytes(8).toString('hex'),lead_id:'TESTE',recipient:s.recipient,company:'Teste de configuração da EGG'});}catch{fail('Não foi possível enviar. Confira as credenciais e a conexão SMTP no servidor.',502);}return send({ok:true});}
  if(route==='/api/notifications/retry'&&req.method==='POST'){requireMaster(user);const s=await notifications.getSettings();if(!s.enabled||!s.recipient)fail('Ative e salve os avisos antes de tentar novamente.');(await db.prepare("UPDATE email_notifications SET status='pending',attempts=0,next_attempt=0,recipient=? WHERE status IN ('failed','pending')").run(s.recipient));flushNotifications();return send({ok:true});}
  if(route==='/api/leads'&&req.method==='GET'){const list=await db.prepare('SELECT * FROM leads ORDER BY id DESC').all();const consultations=await db.prepare('SELECT id,lead_id,status,payment,created_at FROM consultations').all();const byLead=new Map(consultations.map(c=>[c.lead_id,c]));return send({stages,leads:list.map(l=>({...l,access_hash:undefined,request_id:undefined,answers:JSON.parse(l.answers),diagnosis:JSON.parse(l.diagnosis),consultation:byLead.get(l.id)||null}))});}
  const leadMatch=route.match(/^\/api\/leads\/(\d+)$/);if(leadMatch&&req.method==='PATCH'){const b=await body(req),id=Number(leadMatch[1]);if(!stages.includes(b.stage))fail('Etapa inválida.');const r=(await db.prepare('UPDATE leads SET stage=?,notes=? WHERE id=?').run(b.stage,text(b.notes,4000,true),id));if(!r.changes)fail('Contato não encontrado.',404);return send({ok:true});}
  const consultMatch=route.match(/^\/api\/consultations\/(\d+)$/);if(consultMatch&&req.method==='PATCH'){const b=await body(req);if(!['Solicitada','Agendada','Concluída','Cancelada'].includes(b.status)||!['Pendente','Confirmado manualmente','Estornado'].includes(b.payment))fail('Estado inválido.');const r=(await db.prepare('UPDATE consultations SET status=?,payment=? WHERE id=?').run(b.status,b.payment,Number(consultMatch[1])));if(!r.changes)fail('Consulta não encontrada.',404);return send({ok:true});}
  send({error:'Não encontrado.'},404);
 }catch(e){if(e.code==='23505'||e.code==='SQLITE_CONSTRAINT_UNIQUE')return send({error:'Este registro já existe. Atualize a página e tente novamente.'},409);if(!e.status)console.error('Falha interna:',e.code||e.name);send({error:e.status?e.message:'Não foi possível concluir. Tente novamente.'},e.status||500);}
};
