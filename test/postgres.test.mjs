import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createDatabase,postgresQuery} from '../services/database.mjs';
import {createNotificationQueue} from '../services/notifications.mjs';
test('schema e adaptador Postgres: contas, transações, sessões, limites e fila concorrente',async()=>{
 const pg=new PGlite();await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../supabase/migrations/001_egg.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('../supabase/migrations/002_team_access.sql',import.meta.url),'utf8'));
 const client=connection=>({async unsafe(sql,args=[]){const r=await connection.query(sql,args);return Object.assign(r.rows,{count:r.affectedRows??r.rows.length});},begin:fn=>pg.transaction(tx=>fn(client(tx))),end:()=>pg.close()});
 const db=await createDatabase({DATABASE_URL:'postgresql://test-only',DATABASE_SSL:'disable'},{postgresFactory:()=>client(pg)});
 try{
  assert.equal(postgresQuery('SELECT * FROM leads WHERE id=?'),'SELECT * FROM egg.leads WHERE id=$1');
  const user=await db.prepare("INSERT INTO consultants(name,email,password,role) VALUES(?,?,?,'owner')").run('Dono','teste@example.com','hash');assert.equal(user.lastInsertRowid,1);
  await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('token',1,Date.now()+86400000);assert.equal((await db.prepare('SELECT consultants.id,name,email,role FROM sessions JOIN consultants ON consultants.id=sessions.user_id WHERE token=? AND expires>? AND active=1').get('token',Date.now())).role,'owner');
  await assert.rejects(db.transaction(async()=>{await db.prepare('INSERT INTO leads(request_id,access_hash,company,answers,diagnosis) VALUES(?,?,?,?,?)').run('rollback','hash','Rollback','{}','{}');throw new Error('rollback');}));assert.equal((await db.prepare('SELECT * FROM leads').all()).length,0);
  const queue=await createNotificationQueue(db,{ready:()=>true,deliver:async()=>{}});await db.prepare('UPDATE notification_settings SET enabled=1,recipient=? WHERE id=1').run('avisos@example.com');
  const leadId=await db.transaction(async()=>{const r=await db.prepare('INSERT OR IGNORE INTO leads(request_id,access_hash,company,answers,diagnosis) VALUES(?,?,?,?,?)').run('req','hash','Acme','{}','{}');await queue.enqueue(r.lastInsertRowid);return r.lastInsertRowid;});
  assert.equal((await db.prepare('INSERT OR IGNORE INTO leads(request_id,access_hash,company,answers,diagnosis) VALUES(?,?,?,?,?)').run('req','hash','Acme','{}','{}')).changes,0);
  await db.prepare('INSERT OR IGNORE INTO consultations(lead_id,created_at) VALUES(?,?)').run(leadId,new Date().toISOString());assert.equal((await db.prepare('SELECT * FROM consultations WHERE lead_id=?').get(leadId)).payment,'Pendente');
  const query='INSERT INTO rate_limits(key,window_start,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_start<? THEN 1 ELSE rate_limits.count+1 END,window_start=CASE WHEN rate_limits.window_start<? THEN ? ELSE rate_limits.window_start END RETURNING count';
  await db.prepare(query).get('auth',1000,0,0,1000);assert.equal((await db.prepare(query).get('auth',1001,0,0,1001)).count,2);
  let deliveries=0;const deliver=async()=>{deliveries++;await new Promise(resolve=>setTimeout(resolve,20));};const q1=await createNotificationQueue(db,{ready:()=>true,deliver}),q2=await createNotificationQueue(db,{ready:()=>true,deliver});await Promise.all([q1.flush(),q2.flush()]);assert.equal(deliveries,1);assert.equal((await q1.status()).recent[0].status,'sent');
  const permissions=await pg.query("SELECT has_schema_privilege('anon','egg','USAGE') AS access");assert.equal(permissions.rows[0].access,false);
 }finally{await db.close();}
});
