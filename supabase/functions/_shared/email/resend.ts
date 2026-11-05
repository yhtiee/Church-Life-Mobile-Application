/**
 * Minimal Resend client. A direct `fetch` rather than the SDK keeps the Edge
 * Functions free of an npm dependency and quick to cold start.
 *
 * Secrets (set with `supabase secrets set`):
 *   RESEND_API_KEY   required
 *   EMAIL_FROM       default "Church Life <no-reply@churchlife.live>"
 *   EMAIL_REPLY_TO   optional, e.g. a parish office or support inbox
 *   EMAIL_LOGO_URL   optional, overrides the banner logo
 *   EMAIL_SITE_URL   optional, default https://churchlife.live
 */
import { DEFAULT_RENDER_OPTIONS, type RenderOptions, type RenderedEmail } from './layout.ts';

const RESEND_URL = 'https://api.resend.com/emails';

export function renderOptionsFromEnv(): RenderOptions {
  return {
    logoUrl: Deno.env.get('EMAIL_LOGO_URL') || DEFAULT_RENDER_OPTIONS.logoUrl,
    siteUrl: Deno.env.get('EMAIL_SITE_URL') || DEFAULT_RENDER_OPTIONS.siteUrl,
  };
}

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** True when retrying could help (rate limit, outage); false for bad input. */
  retryable?: boolean;
}

export async function sendEmail(
  to: string | { email: string; name?: string | null },
  email: RenderedEmail,
  options: { idempotencyKey?: string; tags?: Record<string, string> } = {}
): Promise<SendResult> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY is not set', retryable: true };

  const from = Deno.env.get('EMAIL_FROM') || 'Church Life <no-reply@churchlife.live>';
  const replyTo = Deno.env.get('EMAIL_REPLY_TO');

  const recipient =
    typeof to === 'string'
      ? to
      : to.name
        ? `${to.name.replace(/[<>"]/g, '')} <${to.email}>`
        : to.email;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  // Resend drops a repeat of the same key for 24 hours, so a retried send
  // after a timeout cannot deliver the email twice.
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  const body: Record<string, unknown> = {
    from,
    to: [recipient],
    subject: email.subject,
    html: email.html,
    text: email.text,
  };
  if (replyTo) body.reply_to = replyTo;
  if (options.tags) {
    // Resend tags allow only ASCII letters, numbers, underscores and dashes.
    body.tags = Object.entries(options.tags).map(([name, value]) => ({
      name,
      value: String(value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 256),
    }));
  }

  try {
    const res = await fetch(RESEND_URL, { method: 'POST', headers, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, id: json?.id };
    return {
      ok: false,
      error: `Resend ${res.status}: ${json?.message ?? json?.name ?? 'unknown error'}`,
      retryable: res.status === 429 || res.status >= 500,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), retryable: true };
  }
}
