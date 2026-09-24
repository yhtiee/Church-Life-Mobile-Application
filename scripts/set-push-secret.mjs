#!/usr/bin/env node
/**
 * Stores the service role key in Supabase Vault as `send_push_service_key`.
 *
 * The push webhook (`public.on_notification_inserted`) reads it from there to
 * authenticate against the send-push Edge Function. Keeping it in Vault means
 * the key is never written into a migration file, so it never reaches git.
 *
 *   node scripts/set-push-secret.mjs
 *
 * Reads from .env: SUPABASE_DB_PASSWORD, EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY.
 * Run it again at any time to rotate the stored value. The key is never
 * printed.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_REF = 'eivpztqeitqsmykxlwuh';
const SECRET_NAME = 'send_push_service_key';

function readEnv() {
  const out = {};
  for (const name of ['.env', '.env.local']) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (match) out[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return { ...out, ...process.env };
}

const env = readEnv();
const password = env.SUPABASE_DB_PASSWORD;
const serviceKey = env.EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY;

if (!password || !serviceKey) {
  console.error('Missing SUPABASE_DB_PASSWORD or EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

// `pg` is not a dependency of the app, so it is only required when this script
// runs. Install it first with: npm i -D pg
let pg;
try {
  pg = createRequire(import.meta.url)('pg');
} catch {
  console.error('This script needs the pg package. Run: npm i -D pg');
  process.exit(1);
}

const client = new pg.Client({
  host: 'aws-0-eu-west-1.pooler.supabase.com',
  port: 5432,
  user: `postgres.${PROJECT_REF}`,
  password,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  const { rows } = await client.query('select id from vault.secrets where name = $1', [SECRET_NAME]);
  if (rows.length) {
    await client.query('select vault.update_secret($1, $2, $3)', [rows[0].id, serviceKey, SECRET_NAME]);
    console.log(`Updated Vault secret ${SECRET_NAME}.`);
  } else {
    await client.query('select vault.create_secret($1, $2, $3)', [
      serviceKey,
      SECRET_NAME,
      'Service role key used by the notification push webhook',
    ]);
    console.log(`Created Vault secret ${SECRET_NAME}.`);
  }
} finally {
  await client.end();
}
