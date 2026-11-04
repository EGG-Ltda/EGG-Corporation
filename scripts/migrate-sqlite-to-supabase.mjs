import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {createDatabase} from '../services/database.mjs';
if(!process.env.DATABASE_URL)throw new Error('Defina DATABASE_URL com a conexão privada do Supabase.');
const sourcePath=process.env.SQLITE_SOURCE||'./data/miru-crm.sqlite';
if(!existsSync(sourcePath))throw new Error('Banco local não encontrado. Confira SQLITE_SOURCE.');
const source=new DatabaseSync(sourcePath,{readOnly:true});
const target=await createDatabase();
const hasTable=table=>!!source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
const layouts={consultants:['id','name','email','password','role','active'],leads:['id','request_id','access_hash','name','email','phone','company','answers','diagnosis','stage','notes','ai_consent','created_at'],consultations:['id','lead_id','status','payment','created_at'],email_notifications:['id','lead_id','recipient','status','attempts','next_attempt','last_error','created_at','sent_at']};
const summary={};
try{
 source.exec('BEGIN');
 await target.transaction(async()=>{
  for(const table of Object.keys(layouts))if(Number((await target.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n)>0)throw new Error('Migração interrompida: o Supabase já contém dados da EGG. Nenhum registro foi sobrescrito.');
  for(const [table,columns]of Object.entries(layouts)){
   const rows=hasTable(table)?source.prepare(`SELECT * FROM ${table} ORDER BY id`).all():[];
   for(const row of rows){if(table==='consultants'){row.role||=summary.consultants?'member':'owner';row.active??=1;}await target.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).run(...columns.map(c=>row[c]??null));summary[table]=(summary[table]||0)+1;}
   await target.prepare(`SELECT setval(pg_get_serial_sequence('egg.${table}','id'),COALESCE(MAX(id),1),COUNT(*)>0) FROM ${table}`).get();
  }
  if(hasTable('notification_settings')){const s=source.prepare('SELECT recipient,enabled FROM notification_settings WHERE id=1').get();if(s)await target.prepare('UPDATE notification_settings SET recipient=?,enabled=? WHERE id=1').run(s.recipient,s.enabled);}
 });source.exec('COMMIT');console.log('Migração concluída. Contagens por tabela:',summary);console.log('Entre no site com o e-mail e senha já usados localmente. As sessões antigas não foram copiadas.');
}catch(e){try{source.exec('ROLLBACK');}catch{}console.error(e.code?'Migração falhou ('+e.code+'). Verifique o schema e a conexão.':e.message);process.exitCode=1;}finally{source.close();await target.close();}
