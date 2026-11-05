/**
 * Sends one queued email from public.email_log through Resend.
 *
 * Postgres queues every notification email by inserting a row into
 * public.email_log. The `email_log_dispatch` trigger then calls this function
 * through pg_net with `{ id }` and the service role key from Vault, the same
 * way `send-push` is called. Retries (public.retry_pending_emails) call it
 * the same way.
 *
 * Only the row id is posted. The function reads the recipient, template and
 * data back from the table itself, so a caller cannot make it send arbitrary
 * content, and the role check below stops anyone without the service role
 * key from triggering sends at all.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isTemplateName, render } from '../_shared/email/templates.ts';
import { renderOptionsFromEnv, sendEmail } from '../_shared/email/resend.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

/** Attempts after which a failing email is given up on. */
const MAX_ATTEMPTS = 3;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Length-independent comparison, so the key cannot be guessed byte by byte. */
function secretsMatch(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The role claim of an already signature-verified JWT, if it carries one. */
function roleOf(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(padded + '='.repeat((4 - (padded.length % 4)) % 4)))?.role ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const authorised = roleOf(bearer) === 'service_role' || secretsMatch(bearer, SERVICE_ROLE_KEY);
  if (!authorised) return json({ error: 'Forbidden' }, 403);

  const payload = await req.json().catch(() => null);
  const id = payload?.id;
  if (typeof id !== 'string') return json({ error: 'Missing id' }, 400);

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY || bearer);

  const { data: row, error: readError } = await supabase
    .from('email_log')
    .select('id, template, to_email, to_name, data, status, attempts')
    .eq('id', id)
    .maybeSingle();

  if (readError) {
    console.error(`send-email: could not read email_log ${id}:`, readError.message);
    return json({ error: 'Lookup failed' }, 500);
  }
  if (!row) return json({ error: 'Not found' }, 404);
  if (row.status === 'sent' || row.status === 'skipped') {
    return json({ message: `Already ${row.status}` });
  }

  const attempts = (row.attempts ?? 0) + 1;
  const finish = (fields: Record<string, unknown>) =>
    supabase
      .from('email_log')
      .update({ attempts, last_attempt_at: new Date().toISOString(), ...fields })
      .eq('id', id);

  if (!isTemplateName(row.template)) {
    await finish({ status: 'failed', error: `Unknown template ${row.template}`, attempts: MAX_ATTEMPTS });
    return json({ error: 'Unknown template' }, 400);
  }

  let email;
  try {
    email = render(row.template, { ...(row.data ?? {}), name: row.to_name, email: row.to_email }, renderOptionsFromEnv());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`send-email: rendering ${row.template} failed:`, message);
    await finish({ status: 'failed', error: `Render failed: ${message}`, attempts: MAX_ATTEMPTS });
    return json({ error: 'Render failed' }, 500);
  }

  const result = await sendEmail({ email: row.to_email, name: row.to_name }, email, {
    idempotencyKey: `email_log/${row.id}`,
    tags: { template: row.template },
  });

  if (result.ok) {
    await finish({ status: 'sent', resend_id: result.id ?? null, sent_at: new Date().toISOString(), error: null });
    return json({ message: 'sent', id: result.id });
  }

  console.error(`send-email: ${row.template} to ${row.id} failed:`, result.error);
  await finish({
    status: 'failed',
    error: result.error ?? 'Unknown error',
    // A permanent rejection (bad address, unverified domain) will not get
    // better on retry, so stop the retry job picking it up again.
    ...(result.retryable ? {} : { attempts: MAX_ATTEMPTS }),
  });
  return json({ error: result.error }, 502);
});
