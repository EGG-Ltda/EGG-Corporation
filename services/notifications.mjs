const answerLabels = {
  "region": "Cidade ou região",
  "website": "Site",
  "socialProfile": "Rede social",
  "segment": "Segmento",
  "presence": "Presença digital",
  "goal": "Principal objetivo",
  "offer": "O que vende e qual problema resolve",
  "audience": "Cliente ideal",
  "differential": "Diferencial",
  "competitors": "Concorrentes",
  "channels": "Canais de aquisição",
  "salesProcess": "Processo de venda",
  "challenge": "Maior desafio",
  "operatingMonths": "Meses de operação",
  "teamSize": "Pessoas na equipe",
  "monthlyRevenue": "Faturamento mensal (R$)",
  "fixedCosts": "Custos fixos mensais (R$)",
  "variableCostPercent": "Custos variáveis (%)",
  "currentMarketingSpend": "Gasto mensal com marketing (R$)",
  "averageTicket": "Ticket médio (R$)",
  "currentLeads": "Contatos por mês",
  "currentConversion": "Conversão atual (%)",
  "projectDescription": "Descrição do projeto",
  "projectInvestment": "Investimento inicial (R$)",
  "monthlyProjectCost": "Custo mensal adicional (R$)",
  "projectLeads": "Novos contatos previstos por mês",
  "projectConversion": "Conversão prevista (%)",
  "horizon": "Período de comparação (meses)",
  "budget": "Faixa de orçamento",
  "urgency": "Quando começar"
};

export function smtpReady(env=process.env){return !!(env.SMTP_HOST&&env.MAIL_FROM);}
export async function deliverNotification({id,lead_id,recipient,company,lead},env=process.env){
 const {default:nodemailer}=await import('nodemailer');
 const secure=String(env.SMTP_PORT||587)==='465';const local=['localhost','127.0.0.1','::1'].includes(env.SMTP_HOST);
 const transport=nodemailer.createTransport({host:env.SMTP_HOST,port:Number(env.SMTP_PORT||587),secure,requireTLS:!secure&&!local,auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASS}:undefined,connectionTimeout:10000,greetingTimeout:5000,socketTimeout:10000});
 let link='Acesse a área da equipe da EGG para revisar as respostas.';
 try{const url=new URL(env.APP_URL);if(url.protocol==='https:'||(['localhost','127.0.0.1'].includes(url.hostname)&&url.protocol==='http:'))link=new URL('/equipe',url).href;}catch{}
 const domain=String(env.MAIL_FROM).match(/@([\w.-]+)/)?.[1]||'egg.local';
 const lines = ['Um novo diagnóstico foi preenchido na EGG.', '', 'Empresa: '+company, 'Referência: #'+lead_id];
 if (lead) {
  const answers = typeof lead.answers === 'string' ? JSON.parse(lead.answers) : (lead.answers || {});
  lines.push('', 'Contato', 'Nome: '+lead.name, 'E-mail: '+lead.email, 'WhatsApp: '+lead.phone, '', 'Respostas do formulário');
  for (const [field, label] of Object.entries(answerLabels)) {
   const value = answers[field];
   lines.push(label+': '+(value === null || value === undefined || value === '' ? 'Não informado' : String(value)));
  }
  lines.push('', 'Contato autorizado: sim', 'Análise com IA autorizada: '+(lead.ai_consent ? 'sim' : 'não'));
 }
 lines.push('', link);
 const result=await transport.sendMail({from:env.MAIL_FROM,to:recipient,subject:`EGG · Novo formulário #${lead_id}`,messageId:`<egg-form-${id}@${domain}>`,text:lines.join('\n')});
 if(!result.accepted?.some(address=>String(address).toLowerCase()===recipient.toLowerCase()))throw Object.assign(new Error('Destinatário não aceito'),{code:'EREJECTED'});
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
 async function flush({batchSize=10,budgetMs=20000,leadId}={}){
  if(busy||!ready()||!(await getSettings()).enabled)return;busy=true;const started=now();
  try{for(let n=0;n<batchSize;n++){
   if(n>0&&now()-started>budgetMs)break;if(!(await getSettings()).enabled)break;
   const filter = leadId === undefined ? '' : ' AND lead_id=?';
   const parameters = [now(),now()];
   if (leadId !== undefined) parameters.push(leadId);
   const row=await db.prepare("SELECT email_notifications.*,leads.company FROM email_notifications JOIN leads ON leads.id=lead_id WHERE status='pending' AND next_attempt<=? AND claimed_until<=?"+filter+" ORDER BY email_notifications.id LIMIT 1").get(...parameters);if(!row)break;
   const token=crypto.randomUUID();const claim=await db.prepare("UPDATE email_notifications SET claim_token=?,claimed_until=? WHERE id=? AND status='pending' AND claimed_until<=?").run(token,now()+120000,row.id,now());if(!claim.changes)continue;
   try{const lead=await db.prepare('SELECT * FROM leads WHERE id=?').get(row.lead_id);await deliver({...row,lead});await db.prepare("UPDATE email_notifications SET status='sent',attempts=attempts+1,sent_at=?,last_error='',claim_token=NULL,claimed_until=0 WHERE id=? AND claim_token=?").run(new Date(now()).toISOString(),row.id,token);}
   catch(e){const attempts=row.attempts+1,code=String(e.code||'ESEND').replace(/[^A-Z0-9_]/g,'').slice(0,30);await db.prepare('UPDATE email_notifications SET status=?,attempts=?,next_attempt=?,last_error=?,claim_token=NULL,claimed_until=0 WHERE id=? AND claim_token=?').run(attempts>=5?'failed':'pending',attempts,now()+Math.min(attempts*60000,300000),'Falha no envio: '+code,row.id,token);}
  }}finally{busy=false;}
 }
 async function deliveryStatus(leadId) {
  const row = await db.prepare('SELECT status,sent_at FROM email_notifications WHERE lead_id=?').get(leadId);
  if (row?.status === 'sent') return {status:'sent', sentAt:row.sent_at};
  const settings = await getSettings();
  if (!settings.enabled || !settings.recipient || !ready()) return {status:'unavailable'};
  return {status:row?.status || 'pending'};
 }
 async function retry(leadId) {
  await enqueue(leadId);
  await db.prepare("UPDATE email_notifications SET status='pending',attempts=0,next_attempt=0,last_error='' WHERE lead_id=? AND status<>'sent' AND claimed_until<=?").run(leadId,now());
  await flush({leadId,batchSize:1});
  return deliveryStatus(leadId);
 }
 return {enqueue,flush,getSettings,deliveryStatus,retry,async status(){return {settings:await getSettings(),smtpConfigured:ready(),counts:await db.prepare('SELECT status,COUNT(*) AS count FROM email_notifications GROUP BY status').all(),recent:await db.prepare('SELECT id,lead_id,recipient,status,attempts,last_error,created_at,sent_at FROM email_notifications ORDER BY id DESC LIMIT 12').all()};}};
}
