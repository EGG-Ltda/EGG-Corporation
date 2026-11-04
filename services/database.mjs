import path from 'node:path';
import {AsyncLocalStorage} from 'node:async_hooks';
const tables=['consultants','sessions','leads','consultations','notification_settings','email_notifications','rate_limits'];
export function postgresQuery(source){
 let sql=source.replace(/INSERT OR IGNORE INTO/gi,'INSERT INTO');
 const ignore=/INSERT OR IGNORE INTO/i.test(source);
 let index=0;sql=sql.replace(/\?/g,()=>'$'+(++index));
 if(ignore)sql=sql.replace(/;?\s*$/,' ON CONFLICT DO NOTHING');
 sql=sql.replace(new RegExp('(?<![\\w.])('+tables.join('|')+')\\b','g'),'egg.$1');
 return sql;
}
export async function createDatabase(env=process.env,{postgresFactory}={}){
 const context=new AsyncLocalStorage();
 const databaseUrl = env.DATABASE_URL || (env.VERCEL ? env.POSTGRES_URL : undefined);
 if(databaseUrl){
  const postgres=postgresFactory||(await import('postgres')).default;
  const sql=postgres(databaseUrl,{max:1,prepare:false,ssl:env.DATABASE_SSL==='disable'?false:'require',idle_timeout:20,connect_timeout:15});
  const db={kind:'postgres',async exec(query){return (context.getStore()||sql).unsafe(postgresQuery(query));},prepare(query){
   const execute=async(mode,args)=>{let statement=postgresQuery(query);if(mode==='run'&&/^\s*INSERT\b/i.test(statement)&&! /\bRETURNING\b/i.test(statement)&&!/^\s*INSERT INTO egg\.sessions\b/i.test(statement))statement+=' RETURNING id';const rows=await (context.getStore()||sql).unsafe(statement,args);if(mode==='get')return rows[0];if(mode==='all')return [...rows];return {changes:rows.count,lastInsertRowid:rows[0]?.id};};
   return {get:(...args)=>execute('get',args),all:(...args)=>execute('all',args),run:(...args)=>execute('run',args)};
  },async transaction(fn){if(context.getStore())return fn();return sql.begin(tx=>context.run(tx,fn));},async close(){await sql.end();}};
  await db.prepare('SELECT id FROM consultants LIMIT 1').all();
  return db;
 }
 if(env.VERCEL)throw new Error('Configure DATABASE_URL e aplique a migração Supabase antes de publicar.');
 const {DatabaseSync}=await import('node:sqlite');const {mkdirSync}=await import('node:fs');const dir=env.DATA_DIR||'./data';mkdirSync(dir,{recursive:true});const sqlite=new DatabaseSync(path.join(dir,'miru-crm.sqlite'));
 // Serializa operações locais para que outras requisições não entrem em uma transação aberta.
 let tail=Promise.resolve();const execute=fn=>{if(context.getStore())return Promise.resolve().then(fn);const task=tail.then(fn);tail=task.catch(()=>{});return task;};
 return {kind:'sqlite',exec:query=>execute(()=>sqlite.exec(query)),prepare(query){return {get:(...args)=>execute(()=>sqlite.prepare(query).get(...args)),all:(...args)=>execute(()=>sqlite.prepare(query).all(...args)),run:(...args)=>execute(()=>sqlite.prepare(query).run(...args))};},transaction:fn=>execute(async()=>{sqlite.exec('BEGIN IMMEDIATE');try{const result=await context.run(true,fn);sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}),close:()=>execute(()=>sqlite.close())};
}
