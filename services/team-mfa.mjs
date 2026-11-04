import {createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function key() {
  const secret = process.env.EGG_MFA_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Object.assign(new Error('MFA indisponível neste ambiente.'), {status:503});
  return createHmac('sha256', secret).update('egg/mfa/v1').digest();
}

export function newFactor() {
  const bytes = randomBytes(20);
  const bits = Array.from(bytes, byte => byte.toString(2).padStart(8, '0')).join('');
  const secret = bits.match(/.{5}/g).map(group => alphabet[parseInt(group, 2)]).join('');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return {secret, stored:Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url')};
}

export function matchFactor(stored, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const encrypted = Buffer.from(stored,'base64url');
  const decipher = createDecipheriv('aes-256-gcm',key(),encrypted.subarray(0,12));
  decipher.setAuthTag(encrypted.subarray(12,28));
  const secret = Buffer.concat([decipher.update(encrypted.subarray(28)),decipher.final()]);
  const now = Math.floor(Date.now()/30000);
  for (const step of [now,now-1,now+1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac('sha1',secret).update(counter).digest();
    const offset = mac[mac.length-1] & 15;
    const expected = String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6,'0');
    if (timingSafeEqual(Buffer.from(code),Buffer.from(expected))) return step;
  }
  return null;
}

export const recoveryHash = code => createHash('sha256').update(code.trim().toLowerCase()).digest('hex');
