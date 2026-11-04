import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

try {
  const {name, email, password} = JSON.parse(readFileSync(0, 'utf8'));
  const displayName = name.trim();
  const address = email.trim().toLowerCase();
  if (!displayName || displayName.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) {
    throw new Error('Informe um nome e e-mail válidos.');
  }
  if (password.trim() !== password || password.length < 10 || password.length > 200) {
    throw new Error('Use de 10 a 200 caracteres, sem espaços nas extremidades.');
  }
  const salt = randomBytes(16).toString('hex');
  const hash = salt + ':' + scryptSync(password, salt, 64).toString('hex');
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  process.stdout.write(`INSERT INTO egg.consultants (name, email, password, role)
SELECT ${literal(displayName)}, ${literal(address)}, ${literal(hash)}, 'owner'
WHERE NOT EXISTS (SELECT 1 FROM egg.consultants)
ON CONFLICT DO NOTHING
RETURNING id, name, email, role;\n`);
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
}
