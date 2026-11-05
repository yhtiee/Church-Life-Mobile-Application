/**
 * Renders every email template with sample data so they can be reviewed in a
 * browser without sending anything.
 *
 *   node scripts/preview-emails.mts            → writes to email-previews/
 *   node scripts/preview-emails.mts out/dir
 *
 * Needs Node 23.6+ (or 22.18+), which runs TypeScript directly. Opens nothing
 * and sends nothing; open email-previews/index.html afterwards.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TEMPLATES, render, type TemplateName, type TemplateData } from '../supabase/functions/_shared/email/templates.ts';
import { DEFAULT_RENDER_OPTIONS } from '../supabase/functions/_shared/email/layout.ts';

// Embed the logo so previews work before it is uploaded to Storage. Real
// emails link to the hosted copy instead: many clients block data: images.
const logoDataUri = `data:image/png;base64,${readFileSync(new URL('../assets/email/logo.png', import.meta.url)).toString('base64')}`;
const previewOptions = { ...DEFAULT_RENDER_OPTIONS, logoUrl: logoDataUri };

const outDir = resolve(process.argv[2] ?? 'email-previews');
mkdirSync(outDir, { recursive: true });

const member = { name: 'Adaeze Okafor', email: 'adaeze@example.com' };
const link = 'https://eivpztqeitqsmykxlwuh.supabase.co/auth/v1/verify?token=pkce_example&type=email_change&redirect_to=https%3A%2F%2Fchurchlife.live';

/** Each preview is one file. A template can appear more than once with different data. */
const SAMPLES: Array<{ file: string; template: TemplateName; data: TemplateData }> = [
  { file: 'password_reset_code', template: 'password_reset_code', data: { ...member, code: '482913' } },
  { file: 'password_changed', template: 'password_changed', data: { ...member, changed_at: '2026-11-05T09:42:00Z' } },
  { file: 'email_change_new', template: 'email_change_confirm', data: { ...member, audience: 'new', current_email: member.email, new_email: 'ada.okafor@example.com', link } },
  { file: 'email_change_current', template: 'email_change_confirm', data: { ...member, audience: 'current', current_email: member.email, new_email: 'ada.okafor@example.com', link } },
  { file: 'reauthentication_code', template: 'reauthentication_code', data: { ...member, code: '551027' } },
  { file: 'signup_confirm', template: 'signup_confirm', data: { ...member, code: '112233', link } },
  { file: 'magic_link', template: 'magic_link', data: { ...member, code: '908172', link } },
  { file: 'invite', template: 'invite', data: { ...member, link } },
  { file: 'welcome', template: 'welcome', data: { ...member, parish_name: 'St. Patrick’s Catholic Church, Warri', group_name: 'Catholic Women Organisation' } },
  { file: 'welcome_no_parish', template: 'welcome', data: { ...member } },
  { file: 'payment_verified', template: 'payment_decision', data: { ...member, id: '7f3c9a1e-2b4d-4e5f-8a9b-0c1d2e3f4a5b', status: 'fulfilled', kind: 'offering', description: 'Sunday thanksgiving offering', category: 'Thanksgiving', amount: 15000, fulfilled_amount: 15000, currency: '₦', date: '2026-11-01', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'payment_verified_adjusted', template: 'payment_decision', data: { ...member, id: '7f3c9a1e-2b4d-4e5f-8a9b-0c1d2e3f4a5b', status: 'fulfilled', kind: 'support', description: 'Building fund', amount: 50000, fulfilled_amount: 45000, currency: '₦', date: '2026-11-01', note: 'We received ₦45,000 on 2 November. Thank you!', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'payment_rejected', template: 'payment_decision', data: { ...member, id: '7f3c9a1e-2b4d-4e5f-8a9b-0c1d2e3f4a5b', status: 'rejected', kind: 'offering', description: 'Harvest levy', amount: 20000, currency: '₦', date: '2026-10-28', note: 'No transfer for this amount reached the parish account. Please confirm the account you paid into.', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'pledge_approved', template: 'pledge_decision', data: { ...member, status: 'approved', title: 'New Parish Hall', target_amount: 250000, currency: '₦', due_date: '2026-12-20', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'pledge_fulfilled', template: 'pledge_decision', data: { ...member, status: 'fulfilled', title: 'New Parish Hall', target_amount: 250000, fulfilled_amount: 250000, currency: '₦', due_date: '2026-12-20', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'pledge_rejected', template: 'pledge_decision', data: { ...member, status: 'rejected', title: 'Christmas decorations', target_amount: 10000, currency: '₦', due_date: '2026-12-01', note: 'This appeal has already closed.', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'mass_booking_receipt', template: 'mass_booking_receipt', data: { ...member, ref_id: 'MI-48K2Q7', date: '2026-11-08', formatted_date: 'Sunday, 8 November 2026', time: '7:00 AM', intention_type: 'thanksgiving', intention_details: 'Thanksgiving for the Okafor family', offertory_amount: '5000', booker_name: 'Adaeze Okafor', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'group_approved', template: 'group_request_decision', data: { ...member, status: 'approved', group_name: 'Catholic Women Organisation', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'group_declined', template: 'group_request_decision', data: { ...member, status: 'rejected', group_name: 'Legion of Mary', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'group_closed_moved', template: 'group_request_decision', data: { ...member, status: 'rejected', moved_parish: true, group_name: 'Legion of Mary' } },
  { file: 'transfer_approved', template: 'parish_transfer_decision', data: { ...member, status: 'approved', from_parish: 'St. Patrick’s Catholic Church, Warri', to_parish: 'Holy Cross Cathedral, Lagos', decided_at: '2026-11-04T15:10:00Z', note: 'We will miss you. God bless your new journey!' } },
  { file: 'transfer_declined', template: 'parish_transfer_decision', data: { ...member, status: 'rejected', from_parish: 'St. Patrick’s Catholic Church, Warri', to_parish: 'Holy Cross Cathedral, Lagos', decided_at: '2026-11-04T15:10:00Z', note: 'Please speak to the parish secretary first.' } },
  { file: 'role_parish_admin', template: 'role_changed', data: { ...member, parish_name: 'St. Patrick’s Catholic Church, Warri', old_role: 'member', new_role: 'parish_admin', old_duty_role: null, new_duty_role: 'parish_secretary', old_super_admin: false, new_super_admin: false } },
  { file: 'role_removed', template: 'role_changed', data: { ...member, parish_name: 'St. Patrick’s Catholic Church, Warri', old_role: 'parish_admin', new_role: 'member', old_duty_role: 'parish_secretary', new_duty_role: null, old_super_admin: false, new_super_admin: false } },
  { file: 'celebration_wish', template: 'celebration_wish', data: { ...member, sender_name: 'Chinedu Eze', message: 'Happy birthday, Ada! May the Lord continue to bless you and your family abundantly.', celebration_title: 'Happy 40th Birthday', parish_name: 'St. Patrick’s Catholic Church, Warri' } },
  { file: 'account_deleted', template: 'account_deleted', data: { ...member } },
  { file: 'deletion_request_received', template: 'deletion_request_received', data: { ...member } },
  { file: 'deletion_request_completed', template: 'deletion_request_decided', data: { ...member, status: 'completed' } },
  { file: 'deletion_request_rejected', template: 'deletion_request_decided', data: { ...member, status: 'rejected' } },
  { file: 'admin_summary', template: 'admin_summary', data: { name: 'Fr. Michael Obi', email: 'fr.obi@example.com', parish_name: 'St. Patrick’s Catholic Church, Warri', week_label: '9 Nov 2026', pending_payments: 6, pending_total: 87500, currency: '₦', pending_pledges: 2, group_requests: 3, transfer_requests: 1, upcoming_masses: 14 } },
  { file: 'admin_summary_caught_up', template: 'admin_summary', data: { name: 'Fr. Michael Obi', email: 'fr.obi@example.com', parish_name: 'St. Patrick’s Catholic Church, Warri', week_label: '9 Nov 2026', pending_payments: 0, pending_pledges: 0, group_requests: 0, transfer_requests: 0, upcoming_masses: 9 } },
];

// Fail loudly if a template has no preview, so new ones are not forgotten.
const covered = new Set(SAMPLES.map((s) => s.template));
const missing = Object.keys(TEMPLATES).filter((t) => !covered.has(t as TemplateName));
if (missing.length) {
  console.error(`No preview sample for: ${missing.join(', ')}`);
  process.exit(1);
}

const cards: string[] = [];
for (const sample of SAMPLES) {
  const email = render(sample.template, sample.data, previewOptions);
  writeFileSync(join(outDir, `${sample.file}.html`), email.html);
  writeFileSync(join(outDir, `${sample.file}.txt`), email.text);
  const subject = email.subject.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  cards.push(`<section id="${sample.file}">
  <header><h2>${subject}</h2><p><code>${sample.template}</code> · <a href="${sample.file}.html" target="_blank">open</a> · <a href="${sample.file}.txt" target="_blank">plain text</a></p></header>
  <iframe src="${sample.file}.html" title="${subject}" loading="lazy"></iframe>
</section>`);
}

// The gallery forces each frame's colour scheme with a CSS override so light
// and dark can be compared without changing the OS setting.
writeFileSync(
  join(outDir, 'index.html'),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Church Life email previews</title>
<style>
  :root { color-scheme: light; --bg:#EEF1F6; --fg:#14213D; --muted:#667085; --card:#fff; --line:#DDE3EC; }
  body { margin:0; font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif; background:var(--bg); color:var(--fg); }
  .top { position:sticky; top:0; z-index:2; background:#1D3557; color:#fff; padding:14px 24px; display:flex; gap:16px; align-items:center; flex-wrap:wrap; border-bottom:4px solid #D4AF37; }
  .top h1 { font-size:18px; margin:0; flex:1; }
  .top label { font-size:14px; display:flex; gap:6px; align-items:center; cursor:pointer; }
  .top select { font:inherit; padding:4px 8px; border-radius:6px; border:0; }
  main { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,660px),1fr)); gap:24px; padding:24px; }
  section { background:var(--card); border:1px solid var(--line); border-radius:14px; overflow:hidden; }
  header { padding:12px 16px; border-bottom:1px solid var(--line); }
  h2 { font-size:15px; margin:0; }
  header p { margin:2px 0 0; font-size:13px; color:var(--muted); }
  iframe { display:block; width:100%; height:980px; border:0; }
</style></head><body>
<div class="top"><h1>Church Life email previews · ${SAMPLES.length} emails</h1>
  <label>Jump to <select onchange="location.hash=this.value">${SAMPLES.map((s) => `<option value="${s.file}">${s.file}</option>`).join('')}</select></label>
  <label><input type="checkbox" id="dark"> Dark mode</label>
</div>
<main>${cards.join('\n')}</main>
<script>
  // Rewrites each email's dark-mode media query so the toggle applies it.
  const toggle = document.getElementById('dark');
  function apply(frame) {
    try {
      const doc = frame.contentDocument; if (!doc) return;
      let style = doc.getElementById('preview-scheme');
      if (!style) {
        style = doc.createElement('style'); style.id = 'preview-scheme';
        const source = [...doc.querySelectorAll('style')].map(s => s.textContent).join('');
        const m = source.match(/@media \(prefers-color-scheme: dark\) \{([\s\S]*)\}\s*$/);
        style.dataset.dark = m ? m[1] : '';
        doc.head.appendChild(style);
        doc.querySelectorAll('style:not(#preview-scheme)').forEach(s => { s.textContent = s.textContent.replace('prefers-color-scheme: dark', 'prefers-color-scheme: no-preference-x'); });
      }
      style.textContent = toggle.checked ? style.dataset.dark : '';
    } catch (e) {}
  }
  document.querySelectorAll('iframe').forEach(f => f.addEventListener('load', () => apply(f)));
  toggle.addEventListener('change', () => document.querySelectorAll('iframe').forEach(apply));
</script>
</body></html>`
);

console.log(`Rendered ${SAMPLES.length} previews to ${outDir}`);
