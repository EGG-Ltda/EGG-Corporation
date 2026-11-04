-- Execute no SQL Editor do seu projeto Supabase antes do deploy.
-- Os dados da EGG ficam em schema privado, acessados somente pela API do servidor.
CREATE SCHEMA IF NOT EXISTS egg;
REVOKE ALL ON SCHEMA egg FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS egg.consultants(id SERIAL PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','member')),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE UNIQUE INDEX IF NOT EXISTS egg_single_owner ON egg.consultants(role) WHERE role='owner';
CREATE TABLE IF NOT EXISTS egg.sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES egg.consultants(id),expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS egg.leads(id SERIAL PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,access_hash TEXT NOT NULL,name TEXT,email TEXT,phone TEXT,company TEXT,answers TEXT NOT NULL,diagnosis TEXT NOT NULL,stage TEXT DEFAULT 'Novo',notes TEXT DEFAULT '',ai_consent INTEGER,created_at TEXT);
CREATE TABLE IF NOT EXISTS egg.consultations(id SERIAL PRIMARY KEY,lead_id INTEGER UNIQUE REFERENCES egg.leads(id),status TEXT DEFAULT 'Solicitada',payment TEXT DEFAULT 'Pendente',created_at TEXT);
CREATE TABLE IF NOT EXISTS egg.notification_settings(id INTEGER PRIMARY KEY CHECK(id=1),recipient TEXT NOT NULL DEFAULT '',enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)));
INSERT INTO egg.notification_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS egg.email_notifications(id SERIAL PRIMARY KEY,lead_id INTEGER UNIQUE REFERENCES egg.leads(id),recipient TEXT,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,next_attempt BIGINT DEFAULT 0,last_error TEXT DEFAULT '',created_at TEXT,sent_at TEXT,claim_token TEXT,claimed_until BIGINT DEFAULT 0);
CREATE INDEX IF NOT EXISTS egg_pending_mail ON egg.email_notifications(status,next_attempt);
CREATE TABLE IF NOT EXISTS egg.rate_limits(key TEXT PRIMARY KEY,window_start BIGINT NOT NULL,count INTEGER NOT NULL);
ALTER TABLE egg.consultants ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.email_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE egg.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA egg FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA egg FROM PUBLIC,anon,authenticated;
