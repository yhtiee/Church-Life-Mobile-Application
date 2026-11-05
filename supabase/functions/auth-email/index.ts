/**
 * Supabase Auth "Send Email" hook.
 *
 * Once the hook is enabled (Dashboard → Authentication → Hooks → Send Email),
 * Supabase stops sending its own auth emails and calls this function instead,
 * so every auth email uses the Church Life templates and goes out through
 * Resend. That means it must handle every auth email type, not just recovery.
 *
 * Deploy WITHOUT JWT verification. Supabase Auth signs the request with the
 * hook secret (Standard Webhooks) rather than sending a user token:
 *   supabase functions deploy auth-email --no-verify-jwt
 *
 * Secrets: SEND_EMAIL_HOOK_SECRET (the "v1,whsec_..." value the dashboard
 * shows when the hook is created), plus the Resend secrets in resend.ts.
 */
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';
import { render, type TemplateName, type TemplateData } from '../_shared/email/templates.ts';
import { renderOptionsFromEnv, sendEmail } from '../_shared/email/resend.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const HOOK_SECRET = (Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? '').replace(/^v1,whsec_/, '');
const DEFAULT_REDIRECT = Deno.env.get('EMAIL_SITE_URL') || 'https://churchlife.live';

interface HookUser {
  id: string;
  email: string;
  new_email?: string;
  user_metadata?: Record<string, unknown>;
}

interface HookEmailData {
  token: string;
  token_hash: string;
  redirect_to: string;
  email_action_type: string;
  site_url: string;
  token_new?: string;
  token_hash_new?: string;
}

/** The error shape Supabase Auth expects back from a failed hook. */
const hookError = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const ok = () => new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });

/** A link that verifies the token on Supabase and then lands on redirect_to. */
function verifyLink(tokenHash: string, type: string, redirectTo: string): string {
  const url = new URL(`${SUPABASE_URL}/auth/v1/verify`);
  url.searchParams.set('token', tokenHash);
  url.searchParams.set('type', type);
  url.searchParams.set('redirect_to', redirectTo || DEFAULT_REDIRECT);
  return url.toString();
}

Deno.serve(async (req) => {
  if (!HOOK_SECRET) {
    console.error('auth-email: SEND_EMAIL_HOOK_SECRET is not set');
    return hookError(500, 'Email hook is not configured');
  }

  const raw = await req.text();
  let user: HookUser;
  let emailData: HookEmailData;
  try {
    const verified = new Webhook(HOOK_SECRET).verify(raw, Object.fromEntries(req.headers)) as {
      user: HookUser;
      email_data: HookEmailData;
    };
    user = verified.user;
    emailData = verified.email_data;
  } catch {
    return hookError(401, 'Invalid hook signature');
  }

  const type = emailData.email_action_type;
  const name = String(user.user_metadata?.fullName ?? user.user_metadata?.full_name ?? '');
  const redirectTo = emailData.redirect_to || DEFAULT_REDIRECT;

  // Each entry is one email to send. Email change can need two.
  const sends: Array<{ to: string; template: TemplateName; data: TemplateData }> = [];

  switch (type) {
    case 'recovery':
      sends.push({ to: user.email, template: 'password_reset_code', data: { code: emailData.token } });
      break;

    case 'reauthentication':
      sends.push({ to: user.email, template: 'reauthentication_code', data: { code: emailData.token } });
      break;

    case 'signup':
      sends.push({
        to: user.email,
        template: 'signup_confirm',
        data: { code: emailData.token, link: verifyLink(emailData.token_hash, 'signup', redirectTo) },
      });
      break;

    case 'magiclink':
    case 'email':
      sends.push({
        to: user.email,
        template: 'magic_link',
        data: { code: emailData.token, link: verifyLink(emailData.token_hash, 'magiclink', redirectTo) },
      });
      break;

    case 'invite':
      sends.push({
        to: user.email,
        template: 'invite',
        data: { link: verifyLink(emailData.token_hash, 'invite', redirectTo) },
      });
      break;

    case 'email_change': {
      const newEmail = user.new_email ?? '';
      const common = { current_email: user.email, new_email: newEmail };
      if (emailData.token_hash_new) {
        // Secure email change: both addresses must confirm. Supabase's naming
        // is crossed here: token_hash_new belongs to the CURRENT address and
        // token_hash to the NEW one. Both links are required either way, so
        // the change only completes once both inboxes have confirmed.
        sends.push({
          to: user.email,
          template: 'email_change_confirm',
          data: { ...common, audience: 'current', link: verifyLink(emailData.token_hash_new, 'email_change', redirectTo) },
        });
        sends.push({
          to: newEmail,
          template: 'email_change_confirm',
          data: { ...common, audience: 'new', link: verifyLink(emailData.token_hash, 'email_change', redirectTo) },
        });
      } else {
        sends.push({
          to: newEmail || user.email,
          template: 'email_change_confirm',
          data: { ...common, audience: 'new', link: verifyLink(emailData.token_hash, 'email_change', redirectTo) },
        });
      }
      break;
    }

    default:
      // Security notifications (password_changed_notification and friends).
      // The password-changed email is sent by a database trigger instead,
      // so it also covers changes made outside Auth's own notification flow.
      // Accept the call so Auth does not treat it as a failure.
      console.log(`auth-email: no template for ${type}; skipped`);
      return ok();
  }

  const opts = renderOptionsFromEnv();
  for (const send of sends) {
    if (!send.to) continue;
    const email = render(send.template, { ...send.data, name, email: send.to }, opts);
    const result = await sendEmail({ email: send.to, name }, email, { tags: { template: send.template } });
    if (!result.ok) {
      console.error(`auth-email: ${type} for ${user.id} failed:`, result.error);
      // Returning an error makes the app's auth call fail, so the member sees
      // that the email did not go out instead of waiting for nothing.
      return hookError(502, 'We could not send the email. Please try again in a moment.');
    }
  }

  return ok();
});
