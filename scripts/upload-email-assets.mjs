#!/usr/bin/env node
/**
 * Uploads the email banner logo to the public `email-assets` bucket.
 *
 *   node scripts/upload-email-assets.mjs
 *
 * The bucket is created by 20261105100000_email_notifications.sql, so push
 * migrations first. Reads EXPO_PUBLIC_SUPABASE_URL and
 * EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY from .env. Safe to re-run: the file
 * is overwritten in place, so the URL in sent emails keeps working.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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
const url = env.EXPO_PUBLIC_SUPABASE_URL;
const serviceKey = env.EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
const BUCKET = 'email-assets';
const files = [{ local: 'assets/email/logo.png', remote: 'logo.png', type: 'image/png' }];

for (const file of files) {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(file.remote, readFileSync(join(root, file.local)), {
      contentType: file.type,
      cacheControl: '31536000',
      upsert: true,
    });
  if (error) {
    console.error(`Upload of ${file.local} failed: ${error.message}`);
    process.exit(1);
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(file.remote);
  console.log(`Uploaded ${file.local} → ${data.publicUrl}`);
}
