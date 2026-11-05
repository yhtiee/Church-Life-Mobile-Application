/**
 * Small formatting helpers shared by every email template.
 *
 * Kept free of Deno and network APIs so the templates can also be rendered by
 * Node for previews (scripts/preview-emails.ts).
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for safe use inside HTML element content and attributes. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/** Titles kept with the name that follows, so "Fr. Michael Obi" → "Fr. Michael". */
const HONORIFICS = new Set([
  'fr', 'father', 'rev', 'revd', 'sr', 'sister', 'br', 'brother', 'msgr', 'mgr', 'deacon', 'dcn',
  'bishop', 'mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'chief', 'sir', 'lady', 'barr', 'engr', 'pastor',
]);

/** The first name, for greetings. Falls back to a neutral greeting target. */
export function firstName(fullName: unknown, fallback = 'there'): string {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  if (parts.length > 1 && HONORIFICS.has(parts[0].replace(/\.$/, '').toLowerCase())) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0];
}

/**
 * Formats an amount with the currency the member recorded.
 *
 * The app stores either a symbol (₦) or an ISO code (NGN), so both are handled.
 */
export function formatMoney(amount: unknown, currency: unknown = '₦'): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) return String(amount ?? '');
  const cur = String(currency ?? '₦').trim() || '₦';
  const digits = value.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (/^[A-Z]{3}$/.test(cur)) {
    try {
      return new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: cur,
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      }).format(value);
    } catch {
      return `${cur} ${digits}`;
    }
  }
  return `${cur}${digits}`;
}

/** A date or timestamp in West Africa Time, e.g. "Thursday, 5 November 2026". */
export function formatDate(value: unknown, withTime = false): string {
  if (!value) return '';
  const raw = String(value);
  // A bare YYYY-MM-DD is a calendar date, not an instant: pin it to midday so
  // no timezone shift can move it to the previous day.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00Z`) : new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
  }) + (withTime ? ' (WAT)' : '');
}

/** "parish_admin" → "Parish admin". */
export function humanise(value: unknown): string {
  const text = String(value ?? '').replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** Pluralises a simple count, e.g. plural(3, 'request') → "3 requests". */
export function plural(count: number, noun: string, pluralNoun = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : pluralNoun}`;
}
