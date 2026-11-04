export function smtpReady(env=process.env){return !!(env.SMTP_HOST&&env.MAIL_FROM);}
export async function deliverNotification({id,lead_id,recipient,company},env=process.env){
 const {default:nodemailer}=await import('nodemailer');
 const secure=String(env.SMTP_PORT||587)==='465';const local=['localhost','127.0.0.1','::1'].includes(env.SMTP_HOST);
 const transport=nodemailer.createTransport({host:env.SMTP_HOST,port:Number(env.SMTP_PORT||587),secure,requireTLS:!secure&&!local,auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASS}:undefined,connectionTimeout:10000,greetingTimeout:5000,socketTimeout:10000});
 let link='Acesse a área da equipe da EGG para revisar as respostas.';
 try{const url=new URL(env.APP_URL);if(url.protocol==='https:'||(['localhost','127.0.0.1'].includes(url.hostname)&&url.protocol==='http:'))link=new URL('/equipe',url).href;}catch{}
 const domain=String(env.MAIL_FROM).match(/@([\w.-]+)/)?.[1]||'egg.local';
 const result=await transport.sendMail({from:env.MAIL_FROM,to:recipient,subject:`EGG · Novo formulário #${lead_id}`,messageId:`<egg-form-${id}@${domain}>`,text:`Um novo diagnóstico foi preenchido na EGG.\n\nEmpresa: ${company}\nReferência: #${lead_id}\n\n${link}\n\nAs respostas e os dados do negócio ficam no painel protegido da equipe.`});
 if(!result.accepted?.length)throw Object.assign(new Error('Destinatário não aceito'),{code:'EREJECTED'});
}
export async function createNotificationQueue(db,{deliver=deliverNotification,ready=()=>smtpReady(),now=Date.now}={}){
 if(db.kind!=='postgres'){
  await db.exec(`CREATE TABLE IF NOT EXISTS notification_settings(id INTEGER PRIMARY KEY CHECK(id=1),recipient TEXT NOT NULL DEFAULT '',enabled INTEGER NOT NULL DEFAULT 0);
  INSERT OR IGNORE INTO notification_settings(id) VALUES(1);
  CREATE TABLE IF NOT EXISTS email_notifications(id INTEGER PRIMARY KEY,lead_id INTEGER UNIQUE REFERENCES leads(id),recipient TEXT,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,next_attempt INTEGER DEFAULT 0,last_error TEXT DEFAULT '',created_at TEXT,sent_at TEXT);`);
  const columns=(await db.prepare('PRAGMA table_info(email_notifications)').all()).map(c=>c.name);
  if(!columns.includes('claim_token'))await db.exec('ALTER TABLE email_notifications ADD COLUMN claim_token TEXT');
  if(!columns.includes('claimed_until'))await db.exec('ALTER TABLE email_notifications ADD COLUMN claimed_until INTEGER NOT NULL DEFAULT 0');
 }
 let busy=false;
 const getSettings=async()=>db.prepare('SELECT recipient,enabled FROM notification_settings WHERE id=1').get();
 async function enqueue(leadId){const s=await getSettings();if(s.enabled&&s.recipient)await db.prepare('INSERT OR IGNORE INTO email_notifications(lead_id,recipient,created_at) VALUES(?,?,?)').run(leadId,s.recipient,new Date(now()).toISOString());}
 async function flush({batchSize=10,budgetMs=20000}={}){
  if(busy||!ready()||!(await getSettings()).enabled)return;busy=true;const started=now();
  try{for(let n=0;n<batchSize;n++){
   if(n>0&&now()-started>budgetMs)break;if(!(await getSettings()).enabled)break;
   const row=await db.prepare("SELECT email_notifications.*,leads.company FROM email_notifications JOIN leads ON leads.id=lead_id WHERE status='pending' AND next_attempt<=? AND claimed_until<=? ORDER BY email_notifications.id LIMIT 1").get(now(),now());if(!row)break;
   const token=crypto.randomUUID();const claim=await db.prepare("UPDATE email_notifications SET claim_token=?,claimed_until=? WHERE id=? AND status='pending' AND claimed_until<=?").run(token,now()+120000,row.id,now());if(!claim.changes)continue;
   try{await deliver(row);await db.prepare("UPDATE email_notifications SET status='sent',attempts=attempts+1,sent_at=?,last_error='',claim_token=NULL,claimed_until=0 WHERE id=? AND claim_token=?").run(new Date(now()).toISOString(),row.id,token);}
   catch(e){const attempts=row.attempts+1,code=String(e.code||'ESEND').replace(/[^A-Z0-9_]/g,'').slice(0,30);await db.prepare('UPDATE email_notifications SET status=?,attempts=?,next_attempt=?,last_error=?,claim_token=NULL,claimed_until=0 WHERE id=? AND claim_token=?').run(attempts>=5?'failed':'pending',attempts,now()+Math.min(attempts*60000,300000),'Falha no envio: '+code,row.id,token);}
  }}finally{busy=false;}
 }
 return {enqueue,flush,getSettings,async status(){return {settings:await getSettings(),smtpConfigured:ready(),counts:await db.prepare('SELECT status,COUNT(*) AS count FROM email_notifications GROUP BY status').all(),recent:await db.prepare('SELECT id,lead_id,recipient,status,attempts,last_error,created_at,sent_at FROM email_notifications ORDER BY id DESC LIMIT 12').all()};}};
}
