#!/usr/bin/env node
// Writes staging/.env with fresh staging-only secrets: Postgres password, JWT secret and the anon
// and service_role keys signed with it, the Studio password, and the agent API token. None of them
// are shared with the live stack. Refuses to overwrite an existing file unless --force.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env');
if (fs.existsSync(envPath) && !process.argv.includes('--force')) {
  console.error(`${envPath} already exists. Pass --force to replace it (the staging database then needs down -v).`);
  process.exit(1);
}

const random = bytes => crypto.randomBytes(bytes).toString('base64url');
const b64url = input => Buffer.from(input).toString('base64url');
const sign = (payload, secret) => {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify(payload));
  return head + '.' + crypto.createHmac('sha256', secret).update(head).digest('base64url');
};

const jwtSecret = random(48);
const iat = Math.floor(Date.now() / 1000), exp = iat + 365 * 24 * 3600;
const values = {
  POSTGRES_PASSWORD: random(24),
  JWT_SECRET: jwtSecret,
  ANON_KEY: sign({ role: 'anon', iss: 'supabase', iat, exp }, jwtSecret),
  SERVICE_ROLE_KEY: sign({ role: 'service_role', iss: 'supabase', iat, exp }, jwtSecret),
  DASHBOARD_PASSWORD: random(18),
  AGENT_API_TOKEN: 'cad_staging_' + random(24),
};
fs.writeFileSync(envPath, Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
console.log(`Wrote ${envPath} (ignored by git).`);
