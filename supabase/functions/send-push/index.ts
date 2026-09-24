/**
 * Turns a row in public.notifications into a push notification.
 *
 * Called by the `trigger_notification_inserted` trigger through pg_net, which
 * sends the service role key from Vault as the bearer token.
 *
 * Edge Functions already verify that the bearer token is a JWT signed by this
 * project, but the anon key passes that check too and ships inside the app
 * bundle. So the token's own `role` claim has to say service_role: only
 * something holding the service role key can present that, and the platform
 * has already proved the signature. Without this check anyone could post any
 * body to this URL and send a notification to any member.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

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
  try {
    const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const authorised = roleOf(bearer) === 'service_role' || secretsMatch(bearer, SERVICE_ROLE_KEY);
    if (!authorised) {
      return json({ error: 'Forbidden' }, 403);
    }

    const payload = await req.json().catch(() => null);
    const record = payload?.record;
    if (!record?.user_id) {
      return json({ error: 'Missing record.user_id' }, 400);
    }

    // Fall back to the caller's key if the platform did not inject one; both
    // carry the service role, which is needed to read any member's token.
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY || bearer);

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('push_token')
      .eq('id', record.user_id)
      .maybeSingle();

    if (profileError) {
      console.error(`Could not read profile ${record.user_id}:`, profileError.message);
      return json({ message: 'Profile lookup failed' });
    }

    const token = profile?.push_token;
    if (!token) {
      // Normal: the member has not opened a build that can register a device.
      return json({ message: 'No push token for user' });
    }

    const message = {
      to: token,
      sound: 'default',
      title: record.title,
      body: record.body,
      // Android needs the channel the app creates at registration time.
      channelId: 'default',
      data: { notificationId: record.id, type: record.type },
    };

    const expoResponse = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(message),
    });

    const result = await expoResponse.json();
    const ticket = Array.isArray(result?.data) ? result.data[0] : result?.data;

    // A token stays in the table until Expo says the device is gone. Leaving
    // dead tokens there means every later notification pays for a failed send,
    // and a reinstalled app would never look registered again.
    if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') {
      await supabase.from('profiles').update({ push_token: null }).eq('id', record.user_id);
      console.log(`Cleared stale push token for ${record.user_id}`);
    } else if (ticket?.status === 'error') {
      console.error(`Expo rejected the push for ${record.user_id}:`, JSON.stringify(ticket));
    }

    return json(result);
  } catch (err) {
    console.error('send-push failed:', err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
