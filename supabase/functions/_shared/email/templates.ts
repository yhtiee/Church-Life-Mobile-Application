/**
 * Every email Church Life sends, by name.
 *
 * Each template turns the data a trigger or the auth hook collected into an
 * `EmailContent` and renders it through the shared layout. Data arrives as
 * loosely typed JSON (from Postgres or Supabase Auth), so templates read it
 * defensively and never assume an optional field is present.
 *
 * Adding an email: write a template here, add it to TEMPLATES, add sample
 * data in scripts/preview-emails.ts, and queue it from SQL with
 * public.queue_email(...).
 */
import {
  type EmailContent,
  type RenderOptions,
  type RenderedEmail,
  DEFAULT_RENDER_OPTIONS,
  renderEmail,
} from './layout.ts';
import { firstName, formatDate, formatMoney, humanise, plural } from './format.ts';

// deno-lint-ignore no-explicit-any
export type TemplateData = Record<string, any>;
export type Template = (data: TemplateData, opts: RenderOptions) => RenderedEmail;

const greet = (d: TemplateData) => `Hi ${firstName(d.name)},`;

/** Minutes a one-time code stays valid. Keep in step with Auth → Email OTP Expiration. */
const OTP_MINUTES = 15;

/** Short, readable reference for a database id. */
const shortRef = (id: unknown) => String(id ?? '').replace(/-/g, '').slice(0, 8).toUpperCase();

// ─────────────────────────────────────────────────────────────
// Auth emails (sent by the auth-email hook)
// ─────────────────────────────────────────────────────────────

const passwordResetCode: Template = (d, o) =>
  renderEmail(
    'Your Church Life password reset code',
    {
      preheader: `Your code is ${d.code}. It expires in ${OTP_MINUTES} minutes.`,
      eyebrow: { text: 'Security', tone: 'info' },
      heading: 'Reset your password',
      greeting: greet(d),
      paragraphs: [
        'We received a request to reset the password for your Church Life account. Enter this code in the app to choose a new password.',
      ],
      code: { value: String(d.code ?? ''), caption: `This code expires in ${OTP_MINUTES} minutes.` },
      callout: {
        tone: 'neutral',
        title: "Didn't ask for this?",
        text: "You can safely ignore this email. Your password won't change unless someone enters this code.",
      },
      closing: ['Never share this code with anyone. The Church Life team will never ask you for it.'],
      footer: { reason: `You're receiving this because a password reset was requested for ${d.email}.` },
    },
    o
  );

const reauthenticationCode: Template = (d, o) =>
  renderEmail(
    'Confirm it’s you',
    {
      preheader: `Your verification code is ${d.code}.`,
      eyebrow: { text: 'Security', tone: 'info' },
      heading: 'Confirm it’s you',
      greeting: greet(d),
      paragraphs: ['Enter this code in the app to confirm a change to your account.'],
      code: { value: String(d.code ?? ''), caption: `This code expires in ${OTP_MINUTES} minutes.` },
      closing: ["If you didn't try to change anything, you can ignore this email."],
      footer: { reason: `You're receiving this because a security check was requested for ${d.email}.` },
    },
    o
  );

const signupConfirm: Template = (d, o) =>
  renderEmail(
    'Confirm your email for Church Life',
    {
      preheader: 'One quick step to finish setting up your account.',
      eyebrow: { text: 'Welcome', tone: 'success' },
      heading: 'Confirm your email',
      greeting: greet(d),
      paragraphs: ['Thanks for joining Church Life. Please confirm this is your email address to finish setting up your account.'],
      button: d.link ? { label: 'Confirm email address', url: d.link } : undefined,
      linkFallback: true,
      code: d.code ? { value: String(d.code), caption: 'Or enter this code in the app.' } : undefined,
      closing: ["If you didn't create an account, you can ignore this email."],
      footer: { reason: `You're receiving this because ${d.email} was used to create a Church Life account.` },
    },
    o
  );

const magicLink: Template = (d, o) =>
  renderEmail(
    'Your Church Life sign-in link',
    {
      preheader: 'Use this link to sign in. It can only be used once.',
      eyebrow: { text: 'Sign in', tone: 'info' },
      heading: 'Sign in to Church Life',
      greeting: greet(d),
      paragraphs: ['Use the button below to sign in. The link can only be used once.'],
      button: d.link ? { label: 'Sign in', url: d.link } : undefined,
      linkFallback: true,
      code: d.code ? { value: String(d.code), caption: 'Or enter this code in the app.' } : undefined,
      closing: ["If you didn't ask to sign in, you can ignore this email."],
      footer: { reason: `You're receiving this because a sign-in link was requested for ${d.email}.` },
    },
    o
  );

const invite: Template = (d, o) =>
  renderEmail(
    "You've been invited to Church Life",
    {
      preheader: 'Accept your invitation to join your parish on Church Life.',
      eyebrow: { text: 'Invitation', tone: 'success' },
      heading: "You've been invited to Church Life",
      paragraphs: [
        'Church Life brings your parish to your phone: daily readings, Mass intentions, giving, groups and parish news.',
        'Accept your invitation to set up your account.',
      ],
      button: d.link ? { label: 'Accept invitation', url: d.link } : undefined,
      linkFallback: true,
      footer: { reason: `You're receiving this because ${d.email} was invited to Church Life.` },
    },
    o
  );

/**
 * Email change confirmation. With secure email change on, Supabase asks both
 * addresses to confirm, so this renders a version for each.
 */
const emailChangeConfirm: Template = (d, o) => {
  const toCurrent = d.audience === 'current';
  return renderEmail(
    toCurrent ? 'Approve the change to your Church Life email' : 'Confirm your new email address',
    {
      preheader: toCurrent
        ? `A request was made to change your sign-in email to ${d.new_email}.`
        : 'Confirm this address to finish updating your account.',
      eyebrow: { text: 'Security', tone: toCurrent ? 'warning' : 'info' },
      heading: toCurrent ? 'Approve your email change' : 'Confirm your new email',
      greeting: greet(d),
      paragraphs: toCurrent
        ? [
            `We received a request to change your Church Life sign-in email from **${d.current_email}** to **${d.new_email}**.`,
            'To keep your account safe, both addresses need to confirm the change.',
          ]
        : [
            `You asked to use **${d.new_email}** as the email for your Church Life account. Tap the button below to confirm it.`,
            "We'll keep using your current address until you do.",
          ],
      button: { label: toCurrent ? 'Approve this change' : 'Confirm email address', url: d.link },
      linkFallback: true,
      callout: toCurrent
        ? {
            tone: 'warning',
            title: "Didn't request this?",
            text: "Don't tap the button. Your email will stay the same. Change your password from your profile to be safe.",
          }
        : undefined,
      closing: toCurrent ? [] : ["If you didn't request this change, you can ignore this email."],
      footer: { reason: `You're receiving this because an email change was requested for your Church Life account.` },
    },
    o
  );
};

// ─────────────────────────────────────────────────────────────
// Account and security
// ─────────────────────────────────────────────────────────────

const passwordChanged: Template = (d, o) =>
  renderEmail(
    'Your Church Life password was changed',
    {
      preheader: 'If this was you, there’s nothing else to do.',
      eyebrow: { text: 'Security', tone: 'success' },
      heading: 'Your password was changed',
      greeting: greet(d),
      paragraphs: [
        `The password for your Church Life account was changed on **${formatDate(d.changed_at, true)}**.`,
        "If this was you, there's nothing else to do.",
      ],
      callout: {
        tone: 'danger',
        title: "Wasn't you?",
        text: 'Reset your password straight away using **Forgot Password?** on the sign-in screen, then let your parish office know.',
      },
      footer: { reason: 'This security notice is sent whenever the password on your account changes.' },
    },
    o
  );

const welcome: Template = (d, o) => {
  const parish = d.parish_name ? String(d.parish_name) : '';
  return renderEmail(
    `Welcome to Church Life, ${firstName(d.name, 'friend')}`,
    {
      preheader: parish
        ? `You're connected to ${parish}. Here's how to get started.`
        : "Your account is ready. Here's how to get started.",
      eyebrow: { text: 'Welcome', tone: 'success' },
      heading: `Welcome, ${firstName(d.name, 'friend')}`,
      paragraphs: [
        parish
          ? `We're so glad you're here. Your account is ready and you're connected to **${parish}**${d.group_name ? `, in **${d.group_name}**` : ''}.`
          : "We're so glad you're here. Your account is ready. When your parish joins Church Life, you can connect to it from your profile.",
        "Here's what you can do in the app:",
        '**Daily readings.** Scripture and the Order of Mass, whenever you need them.',
        '**Mass intentions.** Book an intention and get a receipt straight to your inbox.',
        '**Giving.** Record offerings and pledges to your parish, and see your history.',
        '**Groups.** Join your parish societies, follow updates and chat with members.',
      ],
      closing: ["If you didn't create this account, please let your parish office know."],
      footer: {
        reason: "You're receiving this because you created a Church Life account with this email address.",
        parishName: parish || null,
      },
    },
    o
  );
};

const roleChanged: Template = (d, o) => {
  const parish = d.parish_name ? String(d.parish_name) : 'your parish';
  const lines: string[] = [];

  if (d.new_role !== d.old_role) {
    if (d.new_role === 'parish_admin') {
      lines.push(
        `You're now a **parish admin** for **${parish}**. You can manage members, verify payments and publish announcements from the admin dashboard in the app.`
      );
    } else if (d.old_role === 'parish_admin') {
      lines.push(`Your parish admin access for **${parish}** has been removed. The app will now open in the parishioner view.`);
    } else {
      lines.push(`Your role is now **${humanise(d.new_role)}**.`);
    }
  }
  if (d.new_duty_role !== d.old_duty_role) {
    if (d.new_duty_role) lines.push(`You've been given the title **${humanise(d.new_duty_role)}** at **${parish}**.`);
    else if (d.old_duty_role) lines.push(`Your title **${humanise(d.old_duty_role)}** has been removed.`);
  }
  if (d.new_super_admin !== d.old_super_admin) {
    lines.push(
      d.new_super_admin
        ? "You've been given **platform administrator** access. You can now manage parishes, groups and administrators across Church Life."
        : 'Your platform administrator access has been removed.'
    );
  }

  return renderEmail(
    'Your role in Church Life has changed',
    {
      preheader: lines[0]?.replace(/\*\*/g, '') ?? 'Your access in Church Life has been updated.',
      eyebrow: { text: 'Account', tone: 'info' },
      heading: 'Your role has changed',
      greeting: greet(d),
      paragraphs: lines.length ? lines : ['Your access in Church Life has been updated.'],
      callout: {
        tone: 'warning',
        title: 'Not expecting this?',
        text: 'Roles are changed by parish and platform administrators. If you think this is a mistake, contact your parish office.',
      },
      footer: { reason: 'This notice is sent whenever your access in Church Life changes.', parishName: d.parish_name },
    },
    o
  );
};

const accountDeleted: Template = (d, o) =>
  renderEmail(
    'Your Church Life account has been deleted',
    {
      preheader: 'Your account and profile have been permanently removed.',
      eyebrow: { text: 'Account', tone: 'neutral' },
      heading: 'Your account has been deleted',
      greeting: greet(d),
      paragraphs: [
        'Your Church Life account and profile have been permanently deleted, and you have been signed out on every device.',
        'Records your parish has to keep, such as giving and Mass intentions, have been kept with your name removed.',
      ],
      callout: {
        tone: 'warning',
        title: "Didn't do this?",
        text: 'Contact your parish office straight away.',
      },
      closing: ["You're always welcome back. You can create a new account at any time."],
      footer: { reason: 'This is the last email you will receive about this account.' },
    },
    o
  );

const deletionRequestReceived: Template = (d, o) =>
  renderEmail(
    'We received your account deletion request',
    {
      preheader: "We'll email you again once it has been handled.",
      eyebrow: { text: 'Account', tone: 'neutral' },
      heading: "We've received your request",
      greeting: greet(d),
      paragraphs: [
        `We've received a request to delete the Church Life account for **${d.email}**.`,
        "Our team will review it and email you again once it's been handled.",
      ],
      callout: {
        tone: 'warning',
        title: "Didn't make this request?",
        text: 'Contact your parish office and the request will not go ahead.',
      },
      footer: { reason: `You're receiving this because a deletion request was submitted for ${d.email} on churchlife.live.` },
    },
    o
  );

const deletionRequestDecided: Template = (d, o) => {
  const done = d.status === 'completed';
  return renderEmail(
    done ? 'Your Church Life account has been deleted' : 'About your account deletion request',
    {
      preheader: done ? 'Your deletion request is complete.' : "We weren't able to complete your request.",
      eyebrow: { text: 'Account', tone: done ? 'success' : 'warning' },
      heading: done ? 'Your deletion request is complete' : "We couldn't complete your request",
      greeting: greet(d),
      paragraphs: done
        ? [
            `The Church Life account for **${d.email}** has been deleted.`,
            'Records your parish has to keep, such as giving and Mass intentions, have been kept with your name removed.',
          ]
        : [
            `We weren't able to complete the deletion request for **${d.email}**. This usually means no account uses this email address.`,
            'If you still have the app, you can delete your account yourself from **Profile → Delete Account**.',
          ],
      footer: { reason: `You're receiving this about a deletion request for ${d.email}.` },
    },
    o
  );
};

// ─────────────────────────────────────────────────────────────
// Giving
// ─────────────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = {
  offering: 'offering',
  support: 'parish support',
  celebration: 'celebration gift',
};

const paymentDecision: Template = (d, o) => {
  const kind = KIND_LABEL[String(d.kind)] ?? 'payment';
  const reported = formatMoney(d.amount, d.currency);
  const confirmedValue = d.fulfilled_amount ?? d.amount;
  const confirmed = formatMoney(confirmedValue, d.currency);
  const ok = d.status === 'fulfilled' || d.status === 'approved';
  const parish = d.parish_name ? String(d.parish_name) : 'your parish';
  const differs = ok && d.fulfilled_amount != null && Number(d.fulfilled_amount) !== Number(d.amount);

  return renderEmail(
    ok ? `Your ${confirmed} ${kind} has been confirmed` : `We couldn't confirm your ${reported} payment`,
    {
      preheader: ok
        ? `${parish} has confirmed your ${kind}. Thank you for your generosity.`
        : `${parish} could not match your payment. Here's what to do next.`,
      eyebrow: ok ? { text: 'Payment confirmed', tone: 'success' } : { text: 'Payment not confirmed', tone: 'danger' },
      heading: ok ? `Your ${kind} has been confirmed` : "We couldn't confirm your payment",
      greeting: greet(d),
      paragraphs: ok
        ? [`Thank you. **${parish}** has confirmed your payment of **${confirmed}**. It's now part of your giving record in the app.`]
        : [`**${parish}** wasn't able to match your reported payment of **${reported}** to a transfer in their account.`],
      details: {
        title: 'Payment details',
        rows: [
          ['Type', humanise(kind)],
          ['For', d.description || d.category || ''],
          [differs ? 'Amount reported' : 'Amount', reported],
          ...(differs ? ([['Amount received', confirmed]] as Array<[string, string]>) : []),
          ['Date', formatDate(d.date)],
          ['Reference', shortRef(d.id)],
        ],
      },
      callout: d.note
        ? { tone: ok ? 'info' : 'warning', title: 'Note from your parish', text: String(d.note) }
        : ok
          ? undefined
          : {
              tone: 'warning',
              title: 'What to do next',
              text: 'Check the transfer details, then report the payment again in the app, or speak to your parish office.',
            },
      closing: ok ? ['May God reward your generosity.'] : [],
      footer: { reason: 'You’re receiving this because you reported a payment in Church Life.', parishName: d.parish_name },
    },
    o
  );
};

const pledgeDecision: Template = (d, o) => {
  const amount = formatMoney(d.target_amount, d.currency);
  const status = String(d.status);
  const title = String(d.title ?? 'your pledge');
  const copy = {
    approved: {
      subject: 'Your pledge has been accepted',
      eyebrow: { text: 'Pledge accepted', tone: 'success' as const },
      heading: 'Your pledge has been accepted',
      body: `Thank you. Your pledge of **${amount}** toward **${title}** has been accepted by your parish.`,
    },
    fulfilled: {
      subject: 'Your pledge is fulfilled. Thank you!',
      eyebrow: { text: 'Pledge fulfilled', tone: 'success' as const },
      heading: 'Your pledge is fulfilled',
      body: `Your pledge toward **${title}** has been marked as fulfilled. Thank you for keeping your promise to your parish.`,
    },
    rejected: {
      subject: "Your pledge wasn't accepted",
      eyebrow: { text: 'Pledge not accepted', tone: 'danger' as const },
      heading: "Your pledge wasn't accepted",
      body: `Your pledge of **${amount}** toward **${title}** wasn't accepted by your parish this time.`,
    },
  }[status] ?? {
    subject: 'An update on your pledge',
    eyebrow: { text: 'Pledge', tone: 'info' as const },
    heading: 'An update on your pledge',
    body: `Your pledge toward **${title}** is now **${humanise(status)}**.`,
  };

  return renderEmail(
    copy.subject,
    {
      preheader: copy.body.replace(/\*\*/g, ''),
      eyebrow: copy.eyebrow,
      heading: copy.heading,
      greeting: greet(d),
      paragraphs: [copy.body],
      details: {
        title: 'Pledge details',
        rows: [
          ['Pledge', title],
          ['Amount pledged', amount],
          ['Received', d.fulfilled_amount != null ? formatMoney(d.fulfilled_amount, d.currency) : ''],
          ['Due', formatDate(d.due_date)],
        ],
      },
      callout: d.note ? { tone: 'info', title: 'Note from your parish', text: String(d.note) } : undefined,
      footer: { reason: 'You’re receiving this because you made a pledge in Church Life.', parishName: d.parish_name },
    },
    o
  );
};

const celebrationWish: Template = (d, o) => {
  const sender = String(d.sender_name ?? 'Someone');
  const message = String(d.message ?? '').trim();
  return renderEmail(
    `${sender} sent you a celebration wish`,
    {
      preheader: message ? `“${message.slice(0, 90)}”` : `${sender} is celebrating with you.`,
      eyebrow: { text: 'Celebration', tone: 'warning' },
      heading: 'A celebration wish for you',
      greeting: greet(d),
      paragraphs: [
        `**${sender}** is celebrating with you${d.celebration_title ? ` on **${d.celebration_title}**` : ''}.`,
      ],
      callout: message ? { tone: 'neutral', text: `“${message}”` } : undefined,
      closing: ['Open the app to see every wish on your celebration.'],
      footer: {
        reason: 'You’re receiving this because your parish is celebrating you on Church Life.',
        optional: true,
        parishName: d.parish_name,
      },
    },
    o
  );
};

// ─────────────────────────────────────────────────────────────
// Parish life
// ─────────────────────────────────────────────────────────────

const massBookingReceipt: Template = (d, o) => {
  const offertory = /^\s*\d[\d,.]*\s*$/.test(String(d.offertory_amount ?? ''))
    ? formatMoney(String(d.offertory_amount).replace(/,/g, ''), '₦')
    : String(d.offertory_amount ?? '');
  return renderEmail(
    `Mass intention booked · Ref ${d.ref_id}`,
    {
      preheader: `${humanise(d.intention_type)} intention for ${d.formatted_date || formatDate(d.date)}.`,
      eyebrow: { text: 'Receipt', tone: 'info' },
      heading: 'Your Mass intention is booked',
      greeting: greet(d),
      paragraphs: [
        `Thank you. Your intention has been received by **${d.parish_name || 'your parish'}** and will be offered at the Mass below.`,
      ],
      details: {
        title: 'Booking',
        rows: [
          ['Reference', String(d.ref_id ?? '')],
          ['Mass', [d.formatted_date || formatDate(d.date), d.time].filter(Boolean).join(' · ')],
          ['Intention', humanise(d.intention_type)],
          ['Offered for', String(d.intention_details ?? '')],
          ['Offertory', offertory],
          ['Booked by', String(d.booker_name ?? '')],
        ],
      },
      closing: [
        `Please keep this email as your receipt. If anything needs to change, contact your parish office and quote reference **${d.ref_id}**.`,
      ],
      footer: { reason: 'You’re receiving this because you booked a Mass intention in Church Life.', parishName: d.parish_name },
    },
    o
  );
};

const groupRequestDecision: Template = (d, o) => {
  const group = String(d.group_name ?? 'the group');
  const approved = d.status === 'approved';
  const moved = !approved && d.moved_parish;
  return renderEmail(
    approved ? `You've joined ${group}` : moved ? `Your request to join ${group} was closed` : `Your request to join ${group}`,
    {
      preheader: approved
        ? `Your request to join ${group} has been approved.`
        : moved
          ? 'Groups belong to a parish, so the request closed when you moved.'
          : `Your request to join ${group} wasn't approved this time.`,
      eyebrow: approved ? { text: 'Group approved', tone: 'success' } : { text: 'Group request', tone: 'neutral' },
      heading: approved ? `Welcome to ${group}` : moved ? 'Your group request was closed' : "Your group request wasn't approved",
      greeting: greet(d),
      paragraphs: approved
        ? [`Your request to join **${group}** has been approved. You'll now see the group's updates and chat in the Groups tab.`]
        : moved
          ? [
              `Your request to join **${group}** was closed because you've moved to a new parish.`,
              'Groups belong to a parish, so you can ask to join a group in your new parish from the Groups tab.',
            ]
          : [
              `Your request to join **${group}** wasn't approved this time.`,
              "If you'd like to know more, speak to your parish admin.",
            ],
      footer: { reason: 'You’re receiving this because you asked to join a group in Church Life.', parishName: d.parish_name },
    },
    o
  );
};

const parishTransferDecision: Template = (d, o) => {
  const approved = d.status === 'approved';
  const from = String(d.from_parish ?? 'your previous parish');
  const to = String(d.to_parish ?? 'your new parish');
  return renderEmail(
    approved ? `Welcome to ${to}` : 'Your parish transfer request was declined',
    {
      preheader: approved ? `Your transfer to ${to} is complete.` : `${from} has declined your transfer request.`,
      eyebrow: approved ? { text: 'Transfer complete', tone: 'success' } : { text: 'Transfer declined', tone: 'danger' },
      heading: approved ? 'Your parish transfer is complete' : 'Your transfer request was declined',
      greeting: greet(d),
      paragraphs: approved
        ? [
            `You're now a member of **${to}**.`,
            `Your groups and any title you held at ${from} don't move with you. You can join groups in your new parish from the Groups tab. Your past giving and Mass bookings stay on record.`,
          ]
        : [`**${from}** has declined your request to transfer to **${to}**. You remain a member of ${from}.`],
      details: {
        rows: [
          ['From', from],
          ['To', to],
          ['Decided', formatDate(d.decided_at)],
        ],
      },
      callout: d.note ? { tone: approved ? 'info' : 'warning', title: 'Note from the parish', text: String(d.note) } : undefined,
      footer: { reason: 'You’re receiving this because you asked to transfer parish in Church Life.' },
    },
    o
  );
};

const adminSummary: Template = (d, o) => {
  const parish = String(d.parish_name ?? 'your parish');
  const payments = Number(d.pending_payments ?? 0);
  const pledges = Number(d.pending_pledges ?? 0);
  const groups = Number(d.group_requests ?? 0);
  const transfers = Number(d.transfer_requests ?? 0);
  const masses = Number(d.upcoming_masses ?? 0);
  const waiting = payments + pledges + groups + transfers;

  return renderEmail(
    waiting
      ? `This week at ${parish}: ${plural(waiting, 'item')} waiting for you`
      : `This week at ${parish}: you're all caught up`,
    {
      preheader: waiting
        ? [
            payments && plural(payments, 'payment'),
            pledges && plural(pledges, 'pledge'),
            groups && plural(groups, 'group request'),
            transfers && plural(transfers, 'transfer'),
          ]
            .filter(Boolean)
            .join(', ') + ' to review.'
        : `${plural(masses, 'Mass intention')} booked for the week ahead.`,
      eyebrow: { text: `Weekly summary · ${d.week_label ?? ''}`.trim(), tone: 'info' },
      heading: waiting ? 'Your parish this week' : "You're all caught up",
      greeting: greet(d),
      paragraphs: [
        waiting
          ? `Here's what's waiting for you at **${parish}**.`
          : `Nothing is waiting for review at **${parish}**. Here's a look at the week ahead.`,
      ],
      stats: waiting
        ? [
            {
              label: 'Payments',
              value: String(payments),
              hint: payments && d.pending_total != null ? formatMoney(d.pending_total, d.currency) : 'to verify',
            },
            { label: 'Pledges', value: String(pledges), hint: 'to review' },
            { label: 'Group requests', value: String(groups), hint: 'to decide' },
            { label: 'Transfers', value: String(transfers), hint: 'to decide' },
          ]
        : undefined,
      details: {
        title: 'The week ahead',
        rows: [['Mass intentions booked (next 7 days)', String(masses)]],
      },
      closing: [
        waiting
          ? 'Open the admin dashboard in the app to review them. Members are told the moment you decide.'
          : 'Thank you for all you do for your parish.',
      ],
      footer: {
        reason: `You're receiving this weekly summary because you're a parish admin for ${parish}.`,
        optional: true,
        parishName: d.parish_name,
      },
    },
    o
  );
};

export const TEMPLATES = {
  // Auth hook
  password_reset_code: passwordResetCode,
  reauthentication_code: reauthenticationCode,
  signup_confirm: signupConfirm,
  magic_link: magicLink,
  invite,
  email_change_confirm: emailChangeConfirm,
  // Database triggers
  password_changed: passwordChanged,
  welcome,
  role_changed: roleChanged,
  account_deleted: accountDeleted,
  deletion_request_received: deletionRequestReceived,
  deletion_request_decided: deletionRequestDecided,
  payment_decision: paymentDecision,
  pledge_decision: pledgeDecision,
  celebration_wish: celebrationWish,
  mass_booking_receipt: massBookingReceipt,
  group_request_decision: groupRequestDecision,
  parish_transfer_decision: parishTransferDecision,
  admin_summary: adminSummary,
} satisfies Record<string, Template>;

export type TemplateName = keyof typeof TEMPLATES;

export function isTemplateName(name: unknown): name is TemplateName {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(TEMPLATES, name);
}

/** Renders a template by name. Throws on an unknown name. */
export function render(
  name: TemplateName,
  data: TemplateData,
  opts: RenderOptions = DEFAULT_RENDER_OPTIONS
): RenderedEmail {
  return TEMPLATES[name](data, opts);
}

export type { EmailContent, RenderOptions, RenderedEmail };
