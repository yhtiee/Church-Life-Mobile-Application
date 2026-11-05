/**
 * The one layout every Church Life email is drawn in.
 *
 * Templates describe *what* an email says as an `EmailContent` object; this
 * file decides how it looks, and produces both the HTML and the plain-text
 * part from the same content so the two can never drift apart.
 *
 * Email clients are not browsers. The markup is table based with inline
 * styles so it holds together in Outlook and Gmail, which strip <style>
 * blocks or ignore flexbox. The <style> block below only adds progressive
 * enhancements (dark mode, small screens) for clients that honour it.
 */
import { escapeHtml } from './format.ts';

export type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

export interface EmailContent {
  /** Hidden inbox preview line shown after the subject. */
  preheader: string;
  /** Small label above the heading, e.g. "Security" or "Receipt". */
  eyebrow?: { text: string; tone?: Tone };
  heading: string;
  /** "Hi Ada," */
  greeting?: string;
  /** Body copy. Plain text; wrap words in **double asterisks** for bold. */
  paragraphs: string[];
  /** A large one-time code, e.g. for password reset. */
  code?: { value: string; caption?: string };
  /** A single call to action. */
  button?: { label: string; url: string };
  /** Shown under the button for clients that block buttons. */
  linkFallback?: boolean;
  /** Up to four headline numbers, e.g. the admin summary. */
  stats?: Array<{ label: string; value: string; hint?: string }>;
  /** A two-column table of facts, e.g. a receipt. */
  details?: { title?: string; rows: Array<[string, string]> };
  /** A tinted note, e.g. the admin's reason for a decision. */
  callout?: { tone: Tone; title?: string; text: string };
  /** Copy that follows the code, button, stats, details and callout. */
  closing?: string[];
  /** Why the reader got this email, and whether they can turn it off. */
  footer: { reason: string; optional?: boolean; parishName?: string | null };
}

export interface RenderOptions {
  logoUrl: string;
  siteUrl: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  logoUrl:
    'https://eivpztqeitqsmykxlwuh.supabase.co/storage/v1/object/public/email-assets/logo.png',
  siteUrl: 'https://churchlife.live',
};

// Brand colours, taken from constants/theme.ts.
const C = {
  navy: '#1D3557', // Marian Blue, the banner
  gold: '#D4AF37', // Liturgical Gold, the banner rule
  blue: '#2A6FDB', // primary action
  page: '#F3F5F9',
  card: '#FFFFFF',
  heading: '#14213D',
  text: '#3A4556',
  muted: '#7A8499',
  line: '#E6EAF1',
  codeBg: '#F4F7FC',
};

const TONES: Record<Tone, { fg: string; bg: string; border: string }> = {
  info: { fg: '#1E56B0', bg: '#EEF4FD', border: '#2A6FDB' },
  success: { fg: '#16794A', bg: '#ECF8F1', border: '#22A06B' },
  warning: { fg: '#8A5A00', bg: '#FFF7E6', border: '#D4AF37' },
  danger: { fg: '#B42318', bg: '#FEF1F0', border: '#E5484D' },
  neutral: { fg: '#4B5565', bg: '#F4F6F9', border: '#AAB2C0' },
};

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

/** Escapes, then turns **bold** markers into <strong>. */
function inline(text: string): string {
  return escapeHtml(text).replace(
    /\*\*(.+?)\*\*/g,
    `<strong class="cl-heading" style="color:${C.heading};font-weight:600;">$1</strong>`
  );
}

/** Plain-text version of the same inline markup. */
function plain(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1');
}

function paragraphsHtml(items: string[] | undefined): string {
  return (items ?? [])
    .map(
      (p) =>
        `<p class="cl-text" style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};">${inline(p)}</p>`
    )
    .join('');
}

function codeHtml(code: NonNullable<EmailContent['code']>): string {
  const digits = escapeHtml(code.value);
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
  <tr>
    <td align="center" class="cl-code" style="background:${C.codeBg};border:1px solid ${C.line};border-radius:14px;padding:22px 16px;">
      <div class="cl-accent" style="font-family:${MONO};font-size:34px;line-height:40px;font-weight:700;letter-spacing:10px;color:${C.navy};padding-left:10px;">${digits}</div>
      ${
        code.caption
          ? `<div class="cl-muted" style="font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};margin-top:8px;">${inline(code.caption)}</div>`
          : ''
      }
    </td>
  </tr>
</table>`;
}

function buttonHtml(button: NonNullable<EmailContent['button']>, fallback: boolean): string {
  const url = escapeHtml(button.url);
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
  <tr>
    <td align="center" bgcolor="${C.blue}" style="border-radius:10px;">
      <a href="${url}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(button.label)}</a>
    </td>
  </tr>
</table>
${
  fallback
    ? `<p class="cl-muted" style="margin:-8px 0 24px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};word-break:break-all;">If the button doesn't work, copy this link into your browser:<br><a href="${url}" style="color:${C.blue};text-decoration:underline;">${url}</a></p>`
    : ''
}`;
}

function statsHtml(stats: NonNullable<EmailContent['stats']>): string {
  const cells = stats
    .map(
      (s) => `
    <td class="cl-stat" valign="top" width="${Math.floor(100 / stats.length)}%" style="padding:6px;">
      <div class="cl-code" style="background:${C.codeBg};border:1px solid ${C.line};border-radius:12px;padding:16px 12px;text-align:center;">
        <div class="cl-accent" style="font-family:${FONT};font-size:26px;line-height:32px;font-weight:700;color:${C.navy};">${escapeHtml(s.value)}</div>
        <div class="cl-text" style="font-family:${FONT};font-size:12px;line-height:16px;font-weight:600;color:${C.text};margin-top:4px;">${escapeHtml(s.label)}</div>
        ${
          s.hint
            ? `<div class="cl-muted" style="font-family:${FONT};font-size:11px;line-height:16px;color:${C.muted};margin-top:2px;">${escapeHtml(s.hint)}</div>`
            : ''
        }
      </div>
    </td>`
    )
    .join('');
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;">
  <tr>${cells}</tr>
</table>`;
}

function detailsHtml(details: NonNullable<EmailContent['details']>): string {
  const rows = details.rows
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .map(
      ([label, value], i) => `
    <tr>
      <td class="cl-muted cl-line" style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};width:55%;" valign="top">${escapeHtml(label)}</td>
      <td class="cl-heading cl-line" style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${FONT};font-size:14px;line-height:20px;color:${C.heading};font-weight:600;text-align:right;" valign="top">${escapeHtml(value)}</td>
    </tr>`
    )
    .join('');
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="cl-code" style="margin:4px 0 24px;background:${C.codeBg};border:1px solid ${C.line};border-radius:14px;">
  <tr>
    <td style="padding:6px 20px 6px;">
      ${
        details.title
          ? `<div class="cl-muted" style="padding:14px 0 2px;font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${C.muted};">${escapeHtml(details.title)}</div>`
          : ''
      }
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
    </td>
  </tr>
</table>`;
}

function calloutHtml(callout: NonNullable<EmailContent['callout']>): string {
  const t = TONES[callout.tone];
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;">
  <tr>
    <td class="cl-tone-${callout.tone}" style="background:${t.bg};border-left:4px solid ${t.border};border-radius:10px;padding:14px 18px;">
      ${
        callout.title
          ? `<div class="cl-tone-fg-${callout.tone}" style="font-family:${FONT};font-size:13px;line-height:20px;font-weight:700;color:${t.fg};margin-bottom:2px;">${escapeHtml(callout.title)}</div>`
          : ''
      }
      <div class="cl-tone-fg-${callout.tone}" style="font-family:${FONT};font-size:14px;line-height:22px;color:${t.fg};">${inline(callout.text)}</div>
    </td>
  </tr>
</table>`;
}

function footerHtml(content: EmailContent, opts: RenderOptions): string {
  const { footer } = content;
  const site = escapeHtml(opts.siteUrl.replace(/^https?:\/\//, ''));
  const lines = [
    inline(footer.reason),
    footer.optional
      ? 'You can turn these emails off in the app: open your <strong>Profile</strong> and switch off <strong>Email Updates</strong>.'
      : '',
  ].filter(Boolean);
  return `
<tr>
  <td style="padding:24px 32px 8px;" class="cl-pad">
    ${lines
      .map(
        (l) =>
          `<p class="cl-muted" style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};text-align:center;">${l}</p>`
      )
      .join('')}
    <p class="cl-muted" style="margin:12px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};text-align:center;">
      <strong style="color:${C.navy};" class="cl-heading">Church Life</strong>${footer.parishName ? ` · ${escapeHtml(footer.parishName)}` : ''} · <a href="${escapeHtml(opts.siteUrl)}" style="color:${C.muted};text-decoration:underline;">${site}</a>
    </p>
  </td>
</tr>`;
}

/** Renders the content into a complete HTML document and its text part. */
export function renderEmail(
  subject: string,
  content: EmailContent,
  opts: RenderOptions = DEFAULT_RENDER_OPTIONS
): RenderedEmail {
  const eyebrowTone = TONES[content.eyebrow?.tone ?? 'info'];
  const parishLine = content.footer.parishName || 'Your parish, in your pocket';

  const body = [
    content.eyebrow
      ? `<div class="cl-tone-${content.eyebrow.tone ?? 'info'} cl-tone-fg-${content.eyebrow.tone ?? 'info'}" style="display:inline-block;margin:0 0 14px;padding:4px 10px;border-radius:999px;background:${eyebrowTone.bg};font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${eyebrowTone.fg};">${escapeHtml(content.eyebrow.text)}</div>`
      : '',
    `<h1 class="cl-heading" style="margin:0 0 18px;font-family:${FONT};font-size:24px;line-height:32px;font-weight:700;color:${C.heading};letter-spacing:-0.2px;">${escapeHtml(content.heading)}</h1>`,
    content.greeting ? paragraphsHtml([content.greeting]) : '',
    paragraphsHtml(content.paragraphs),
    content.code ? codeHtml(content.code) : '',
    content.button ? buttonHtml(content.button, !!content.linkFallback) : '',
    content.stats?.length ? statsHtml(content.stats) : '',
    content.details?.rows.length ? detailsHtml(content.details) : '',
    content.callout ? calloutHtml(content.callout) : '',
    paragraphsHtml(content.closing),
  ].join('');

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<style>
  body { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; }
  a { color:${C.blue}; }
  @media (max-width:620px) {
    .cl-pad { padding-left:22px !important; padding-right:22px !important; }
    .cl-stat { display:block !important; width:100% !important; }
  }
  @media (prefers-color-scheme: dark) {
    .cl-page { background:#0B1220 !important; }
    .cl-card { background:#141C2E !important; }
    .cl-heading { color:#F2F5FA !important; }
    .cl-text { color:#C9D1DE !important; }
    .cl-muted { color:#8C96A8 !important; }
    .cl-code { background:#1B2539 !important; border-color:#27324A !important; }
    .cl-line { border-color:#27324A !important; }
    .cl-accent { color:#8DB4F2 !important; }
    .cl-tone-info { background:#16263F !important; }
    .cl-tone-success { background:#12291F !important; }
    .cl-tone-warning { background:#2B2410 !important; }
    .cl-tone-danger { background:#2E1618 !important; }
    .cl-tone-neutral { background:#1B2539 !important; }
    .cl-tone-fg-info { color:#8DB4F2 !important; }
    .cl-tone-fg-success { color:#6FD3A0 !important; }
    .cl-tone-fg-warning { color:#E9C861 !important; }
    .cl-tone-fg-danger { color:#F49A9C !important; }
    .cl-tone-fg-neutral { color:#C9D1DE !important; }
  }
</style>
</head>
<body class="cl-page" style="margin:0;padding:0;background:${C.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};">${escapeHtml(content.preheader)}${'&#8204;&nbsp;'.repeat(60)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="cl-page" style="background:${C.page};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
          <!-- Banner -->
          <tr>
            <td bgcolor="${C.navy}" style="background:${C.navy};border-radius:18px 18px 0 0;padding:26px 32px;" class="cl-pad">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="width:48px;">
                    <img src="${escapeHtml(opts.logoUrl)}" width="48" height="48" alt="Church Life" style="display:block;width:48px;height:48px;border-radius:24px;background:#FFFFFF;border:0;">
                  </td>
                  <td valign="middle" style="padding-left:14px;">
                    <div style="font-family:${FONT};font-size:19px;line-height:24px;font-weight:700;color:#FFFFFF;letter-spacing:-0.2px;">Church Life</div>
                    <div style="font-family:${FONT};font-size:11px;line-height:16px;font-weight:600;color:#B9C6DB;letter-spacing:1.2px;text-transform:uppercase;">${escapeHtml(parishLine)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr><td bgcolor="${C.gold}" style="background:${C.gold};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
          <!-- Card -->
          <tr>
            <td class="cl-card cl-pad" bgcolor="${C.card}" style="background:${C.card};border-radius:0 0 18px 18px;padding:36px 32px 20px;">
              ${body}
              <p class="cl-text" style="margin:8px 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};">God bless,<br><strong class="cl-heading" style="color:${C.heading};">The Church Life team</strong></p>
            </td>
          </tr>
          ${footerHtml(content, opts)}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text: renderText(content, opts) };
}

/** The plain-text part, for clients that do not render HTML and for spam scoring. */
function renderText(content: EmailContent, opts: RenderOptions): string {
  const out: string[] = [];
  out.push(content.heading.toUpperCase(), '');
  if (content.greeting) out.push(plain(content.greeting), '');
  for (const p of content.paragraphs) out.push(plain(p), '');
  if (content.code) {
    out.push(`    ${content.code.value}`, '');
    if (content.code.caption) out.push(plain(content.code.caption), '');
  }
  if (content.button) out.push(`${content.button.label}: ${content.button.url}`, '');
  if (content.stats?.length) {
    for (const s of content.stats) out.push(`- ${s.label}: ${s.value}${s.hint ? ` (${s.hint})` : ''}`);
    out.push('');
  }
  if (content.details?.rows.length) {
    if (content.details.title) out.push(content.details.title.toUpperCase());
    for (const [label, value] of content.details.rows) {
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        out.push(`${label}: ${value}`);
      }
    }
    out.push('');
  }
  if (content.callout) {
    out.push(`${content.callout.title ? `${content.callout.title}: ` : ''}${plain(content.callout.text)}`, '');
  }
  for (const p of content.closing ?? []) out.push(plain(p), '');
  out.push('God bless,', 'The Church Life team', '', '---');
  out.push(plain(content.footer.reason));
  if (content.footer.optional) {
    out.push('You can turn these emails off in the app: open your Profile and switch off Email Updates.');
  }
  out.push(`Church Life${content.footer.parishName ? ` · ${content.footer.parishName}` : ''} · ${opts.siteUrl}`);
  return out.join('\n');
}
