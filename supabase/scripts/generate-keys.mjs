#!/usr/bin/env node
// Creates supabase/.env with a fresh Postgres password, JWT secret, and the anon and
// service_role JWTs signed with it. Refuses to overwrite an existing .env unless --force.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');
const force = process.argv.includes('--force');

if (fs.existsSync(envPath) && !force) {
  console.error(`${envPath} already exists. Pass --force to replace it (this invalidates existing keys).`);
  process.exit(1);
}

const b64url = (input) => Buffer.from(input).toString('base64url');
const random = (bytes) => crypto.randomBytes(bytes).toString('base64url');

function signJwt(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

const jwtSecret = random(48);
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 10 * 365 * 24 * 3600;
const values = {
  POSTGRES_PASSWORD: random(24),
  JWT_SECRET: jwtSecret,
  ANON_KEY: signJwt({ role: 'anon', iss: 'supabase', iat, exp }, jwtSecret),
  SERVICE_ROLE_KEY: signJwt({ role: 'service_role', iss: 'supabase', iat, exp }, jwtSecret),
  DASHBOARD_PASSWORD: random(18),
};

const template = fs.readFileSync(examplePath, 'utf8');
const output = template.replace(/^([A-Z_]+)=.*$/gm, (line, key) => (key in values ? `${key}=${values[key]}` : line));
fs.writeFileSync(envPath, output, { mode: 0o600 });

console.log(`Wrote ${envPath}`);
console.log('\nPut this in the Cadence .env (repo root):');
console.log(`SUPABASE_SERVICE_ROLE_KEY=${values.SERVICE_ROLE_KEY}`);
console.log(`\nStudio: http://localhost:3010 (user "supabase", password in supabase/.env)`);
