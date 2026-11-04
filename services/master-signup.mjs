import {createCipheriv, createDecipheriv, createHash, createHmac, randomBytes} from 'node:crypto';

const cookieName = 'egg_master_signup';
const lifetime = 1800;

export function masterSignupConfig(env = process.env) {
  const email = env.MASTER_EMAIL?.trim().toLowerCase();
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  const secret = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const app = env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL && 'https://' + env.VERCEL_PROJECT_PRODUCTION_URL);
  if (!email || !apiKey || !secret || !env.SUPABASE_URL || !app) return null;
  try {
    const supabase = new URL(env.SUPABASE_URL);
    const redirect = new URL('/equipe', app);
    if (supabase.protocol !== 'https:' || redirect.protocol !== 'https:') return null;
    return {email, apiKey, supabase, redirect, key:createHmac('sha256',secret).update('egg/master-signup/v1').digest()};
  } catch {
    return null;
  }
}

function pendingCookie(value, maxAge) {
  return `${cookieName}=${value}; Path=/api/setup; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

async function authRequest(config, path, body) {
  const response = await fetch(new URL(path, config.supabase), {
    method:'POST',
    headers:{apikey:config.apiKey, 'Content-Type':'application/json'},
    body:JSON.stringify(body),
    signal:AbortSignal.timeout(10000)
  });
  return response.ok ? response.json() : null;
}

export async function beginMasterSignup(config, profile) {
  const verifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
  const path = '/auth/v1/otp?redirect_to=' + encodeURIComponent(config.redirect.href);
  const result = await authRequest(config, path, {
    email:profile.email, create_user:true,
    code_challenge:codeChallenge, code_challenge_method:'s256'
  });
  if (!result) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify({...profile, verifier, expires:Date.now()+lifetime*1000}),'utf8'),cipher.final()]);
  return pendingCookie(Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url'), lifetime);
}

export async function verifyMasterSignup(config, cookieHeader, code) {
  const value = cookieHeader?.split(';').map(item=>item.trim()).find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if (!value || value.length > 3000) return null;
  let pending;
  try {
    const data = Buffer.from(value,'base64url');
    const decipher = createDecipheriv('aes-256-gcm',config.key,data.subarray(0,12));
    decipher.setAuthTag(data.subarray(12,28));
    pending = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
  if (pending.expires < Date.now() || pending.email !== config.email) return null;
  const result = await authRequest(config,'/auth/v1/token?grant_type=pkce',{auth_code:code,code_verifier:pending.verifier});
  if (result?.user?.email?.toLowerCase() !== pending.email || !result.user.email_confirmed_at) return null;
  return {name:pending.name,email:pending.email,passwordHash:pending.passwordHash,clearCookie:pendingCookie('',0)};
}
