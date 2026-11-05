-- Transactional email through Resend.
--
-- Every notification email is queued in public.email_log by a trigger on the
-- table where the event happens. Inserting the row calls the send-email Edge
-- Function through pg_net, using the same Vault-stored service role key as the
-- push webhook (see 20260924100000_push_webhook_auth.sql and
-- scripts/set-push-secret.mjs). The function renders the template, sends it
-- through Resend and records the outcome on the row.
--
-- Why triggers rather than the app: in-app notifications are written by the
-- person acting, so a decision made by an admin notifies the admin. Emails
-- about a decision must reach the member it affects, and must go out even
-- when the change is made by a database function, so they are queued here.
--
-- Auth emails (password reset code, email change) are NOT sent from here:
-- they go through the auth-email Send Email hook.
--
-- Every trigger swallows its own errors. A failure to queue an email must
-- never stop a payment being verified or a profile being created.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ─────────────────────────────────────────────────────────────
-- 1. Preference
-- ─────────────────────────────────────────────────────────────

-- Covers only the optional emails (celebration wishes, the admin weekly
-- summary). Security notices and receipts always go out.
alter table public.profiles
  add column if not exists email_updates boolean not null default true;

-- ─────────────────────────────────────────────────────────────
-- 2. The outbox
-- ─────────────────────────────────────────────────────────────

create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  template text not null,
  -- Not a foreign key: the row must outlive the account, e.g. the
  -- "account deleted" email is queued as the profile disappears.
  user_id uuid,
  to_email text not null,
  to_name text,
  data jsonb not null default '{}'::jsonb,
  -- One email per event. A trigger that fires twice for the same event
  -- produces the same key, and the second insert is ignored.
  dedupe_key text not null,
  status text not null default 'queued',
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  resend_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint email_log_dedupe_key_unique unique (dedupe_key),
  constraint email_log_status_check check (status in ('queued', 'sent', 'failed', 'skipped'))
);

create index if not exists email_log_pending_idx
  on public.email_log (created_at)
  where status in ('queued', 'failed');

create index if not exists email_log_template_recent_idx
  on public.email_log (template, created_at desc);

alter table public.email_log enable row level security;

-- Readable by platform administrators for troubleshooting. Nobody writes
-- through the API: the triggers and the Edge Function (service role) do.
drop policy if exists "Super admins read email log" on public.email_log;
create policy "Super admins read email log"
  on public.email_log for select
  using (public.is_super_admin());

-- ─────────────────────────────────────────────────────────────
-- 3. Queueing and dispatch
-- ─────────────────────────────────────────────────────────────

-- Posts one queued row to the send-email Edge Function.
create or replace function public.dispatch_email(log_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  service_key text;
begin
  select decrypted_secret into service_key
  from vault.decrypted_secrets
  where name = 'send_push_service_key';

  -- The row stays queued, and the retry job sends it once the key exists.
  if service_key is null then
    raise warning 'Vault secret send_push_service_key is missing; email % left queued', log_id;
    return;
  end if;

  perform net.http_post(
    url := 'https://eivpztqeitqsmykxlwuh.supabase.co/functions/v1/send-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || service_key
    ),
    body := jsonb_build_object('id', log_id),
    timeout_milliseconds := 10000
  );
end;
$$;

create or replace function public.email_log_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.dispatch_email(new.id);
  exception when others then
    -- Keep the row: the retry job will pick it up.
    raise warning 'Could not dispatch email %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists email_log_dispatch on public.email_log;
create trigger email_log_dispatch
  after insert on public.email_log
  for each row
  when (new.status = 'queued')
  execute function public.email_log_dispatch();

-- Queues an email to an address directly. Returns the log id, or null when
-- the email was a duplicate or could not be queued.
create or replace function public.queue_email_to(
  p_template text,
  p_email text,
  p_name text,
  p_data jsonb,
  p_dedupe_key text,
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_email is null or btrim(p_email) = '' then
    return null;
  end if;

  insert into public.email_log (template, user_id, to_email, to_name, data, dedupe_key)
  values (p_template, p_user_id, btrim(p_email), nullif(btrim(coalesce(p_name, '')), ''),
          coalesce(p_data, '{}'::jsonb), p_dedupe_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;

  return v_id;
exception when others then
  raise warning 'Could not queue % email (%): %', p_template, p_dedupe_key, sqlerrm;
  return null;
end;
$$;

-- Queues an email to a member. The address comes from auth.users, the
-- confirmed sign-in email, not profiles.email.
create or replace function public.queue_email(
  p_template text,
  p_user_id uuid,
  p_data jsonb,
  p_dedupe_key text,
  p_optional boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_name text;
  v_wants_updates boolean;
begin
  if p_user_id is null then
    return null;
  end if;

  select u.email, p."fullName", coalesce(p.email_updates, true)
    into v_email, v_name, v_wants_updates
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user_id;

  if v_email is null then
    return null;
  end if;
  if p_optional and not v_wants_updates then
    return null;
  end if;

  return public.queue_email_to(p_template, v_email, v_name, p_data, p_dedupe_key, p_user_id);
exception when others then
  raise warning 'Could not queue % email for %: %', p_template, p_user_id, sqlerrm;
  return null;
end;
$$;

-- These run with elevated rights and must never be callable from the app:
-- otherwise anyone could email any member any content. Supabase grants new
-- functions to anon and authenticated by default, so revoke those too.
revoke all on function public.dispatch_email(uuid) from public, anon, authenticated;
revoke all on function public.queue_email_to(text, text, text, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.queue_email(text, uuid, jsonb, text, boolean) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. Account and security emails
-- ─────────────────────────────────────────────────────────────

-- 4a. Welcome, when a profile is created at registration.
create or replace function public.email_on_profile_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.queue_email(
    'welcome',
    new.id,
    jsonb_build_object('parish_name', new."parishName", 'group_name', new."groupName"),
    'welcome:' || new.id
  );
  return new;
exception when others then
  raise warning 'Welcome email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_profile_created on public.profiles;
create trigger email_profile_created
  after insert on public.profiles
  for each row execute function public.email_on_profile_created();

-- 4b. Password changed, from any path: reset code, Change Password, or the
-- dashboard. A first password set on an account without one is not a change.
create or replace function public.email_on_password_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password
     and coalesce(old.encrypted_password, '') <> '' then
    perform public.queue_email(
      'password_changed',
      new.id,
      jsonb_build_object('changed_at', now()),
      'password_changed:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
    );
  end if;
  return new;
exception when others then
  raise warning 'Password change email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_password_changed on auth.users;
create trigger email_password_changed
  after update of encrypted_password on auth.users
  for each row execute function public.email_on_password_changed();

-- 4c. Keep profiles.email in step with the confirmed sign-in email. The app
-- used to write the new address to the profile before it was confirmed; now
-- the profile follows auth.users once Supabase confirms the change.
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles
    set email = new.email
    where id = new.id and email is distinct from new.email;
  end if;
  return new;
exception when others then
  raise warning 'Could not sync profile email for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists sync_profile_email on auth.users;
create trigger sync_profile_email
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- 4d. Role, duty title or platform access changed. Skipped when the parish
-- changes in the same update: a transfer clears the title as a side effect,
-- and the transfer email already explains that.
create or replace function public.email_on_role_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.role is distinct from old.role
      or new.duty_role is distinct from old.duty_role
      or new.is_super_admin is distinct from old.is_super_admin)
     and new."parishId" is not distinct from old."parishId" then
    perform public.queue_email(
      'role_changed',
      new.id,
      jsonb_build_object(
        'parish_name', new."parishName",
        'old_role', old.role,
        'new_role', new.role,
        'old_duty_role', old.duty_role,
        'new_duty_role', new.duty_role,
        'old_super_admin', coalesce(old.is_super_admin, false),
        'new_super_admin', coalesce(new.is_super_admin, false)
      ),
      'role_changed:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
    );
  end if;
  return new;
exception when others then
  raise warning 'Role change email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_role_changed on public.profiles;
create trigger email_role_changed
  after update of role, duty_role, is_super_admin on public.profiles
  for each row execute function public.email_on_role_changed();

-- 4e. Account deleted. The profile row is going, so its own email is used.
create or replace function public.email_on_profile_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.queue_email_to(
    'account_deleted',
    old.email,
    old."fullName",
    '{}'::jsonb,
    'account_deleted:' || old.id
  );
  return old;
exception when others then
  raise warning 'Account deletion email not queued for %: %', old.id, sqlerrm;
  return old;
end;
$$;

drop trigger if exists email_profile_deleted on public.profiles;
create trigger email_profile_deleted
  after delete on public.profiles
  for each row execute function public.email_on_profile_deleted();

-- 4f. Web deletion requests. Anyone can file one without signing in, so the
-- acknowledgement is rate limited: otherwise the form could be used to send
-- mail to any address.
create or replace function public.email_on_deletion_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if exists (
      select 1 from public.email_log
      where template = 'deletion_request_received'
        and lower(to_email) = lower(btrim(new.email))
        and created_at > now() - interval '24 hours'
    ) then
      return new;
    end if;
    if (
      select count(*) from public.email_log
      where template = 'deletion_request_received'
        and created_at > now() - interval '1 hour'
    ) >= 30 then
      raise warning 'Deletion request acknowledgements are rate limited; skipped %', new.id;
      return new;
    end if;

    perform public.queue_email_to(
      'deletion_request_received',
      new.email,
      new.full_name,
      jsonb_build_object('request_id', new.id),
      'deletion_request:' || new.id || ':received'
    );
  elsif new.status is distinct from old.status and new.status in ('completed', 'rejected') then
    perform public.queue_email_to(
      'deletion_request_decided',
      new.email,
      new.full_name,
      jsonb_build_object('request_id', new.id, 'status', new.status),
      'deletion_request:' || new.id || ':' || new.status
    );
  end if;
  return new;
exception when others then
  raise warning 'Deletion request email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_deletion_request on public.account_deletion_requests;
create trigger email_deletion_request
  after insert or update of status on public.account_deletion_requests
  for each row execute function public.email_on_deletion_request();

-- ─────────────────────────────────────────────────────────────
-- 5. Giving
-- ─────────────────────────────────────────────────────────────

-- 5a. A reported payment verified or rejected (verify_payment, or the admin
-- finances screen), sent to the member who reported it.
create or replace function public.email_on_donation_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parish text;
begin
  if new.status is distinct from old.status
     and new.status in ('approved', 'fulfilled', 'rejected')
     and new.user_id is not null then
    select name into v_parish from public.parishes where id::text = new.parish_id::text;

    perform public.queue_email(
      'payment_decision',
      new.user_id,
      jsonb_build_object(
        'id', new.id,
        'status', new.status,
        'kind', new.kind,
        'description', new.description,
        'category', new.category,
        'amount', new.amount,
        'fulfilled_amount', new.fulfilled_amount,
        'currency', new.currency,
        'date', new.date,
        'note', new.admin_notes,
        'parish_name', v_parish
      ),
      'payment_decision:' || new.id || ':' || new.status
    );
  end if;
  return new;
exception when others then
  raise warning 'Payment decision email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_donation_decided on public.donations;
create trigger email_donation_decided
  after update of status on public.donations
  for each row execute function public.email_on_donation_decided();

-- 5b. A celebration wish, sent to the person being celebrated. Mirrors the
-- in-app notification in 20260912210000_celebration_wishes.sql. Optional.
create or replace function public.email_on_celebration_wish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender text;
  v_title text;
  v_parish text;
begin
  if new.kind is distinct from 'celebration'
     or new.beneficiary_id is null
     or new.beneficiary_id is not distinct from new.user_id then
    return new;
  end if;

  if new.is_anonymous then
    v_sender := 'Someone';
  else
    select p."fullName" into v_sender from public.profiles p where p.id = new.user_id;
    v_sender := coalesce(v_sender, 'A parishioner');
  end if;

  select c.title into v_title from public.celebrations c where c.id = new.celebration_id;
  select name into v_parish from public.parishes where id::text = new.parish_id::text;

  perform public.queue_email(
    'celebration_wish',
    new.beneficiary_id,
    jsonb_build_object(
      'sender_name', v_sender,
      'message', left(btrim(coalesce(new.prayer_note, '')), 500),
      'celebration_title', v_title,
      'parish_name', v_parish
    ),
    'celebration_wish:' || new.id,
    true
  );
  return new;
exception when others then
  raise warning 'Celebration wish email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_celebration_wish on public.donations;
create trigger email_celebration_wish
  after insert on public.donations
  for each row execute function public.email_on_celebration_wish();

-- 5c. A pledge accepted, rejected or fulfilled.
create or replace function public.email_on_pledge_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parish text;
begin
  if new.status is distinct from old.status
     and new.status in ('approved', 'fulfilled', 'rejected')
     and new.user_id is not null then
    select name into v_parish from public.parishes where id::text = new.parish_id::text;

    perform public.queue_email(
      'pledge_decision',
      new.user_id,
      jsonb_build_object(
        'id', new.id,
        'status', new.status,
        'title', new.title,
        'target_amount', new."targetAmount",
        'fulfilled_amount', new.fulfilled_amount,
        'currency', new.currency,
        'due_date', new."dueDate",
        'note', new.admin_notes,
        'parish_name', v_parish
      ),
      'pledge_decision:' || new.id || ':' || new.status
    );
  end if;
  return new;
exception when others then
  raise warning 'Pledge decision email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_pledge_decided on public.pledges;
create trigger email_pledge_decided
  after update of status on public.pledges
  for each row execute function public.email_on_pledge_decided();

-- ─────────────────────────────────────────────────────────────
-- 6. Parish life
-- ─────────────────────────────────────────────────────────────

-- 6a. Mass intention receipt. Keyed on the booking reference, so a booking
-- the app re-syncs from the device never produces a second receipt.
create or replace function public.email_on_mass_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is null then
    return new;
  end if;

  perform public.queue_email(
    'mass_booking_receipt',
    new.user_id,
    jsonb_build_object(
      'ref_id', new."refId",
      'date', new.date,
      'formatted_date', new."formattedDate",
      'day', new.day,
      'time', new.time,
      'intention_type', new."intentionType",
      'intention_details', new."intentionDetails",
      'offertory_amount', new."offertoryAmount",
      'booker_name', new."bookerName",
      'parish_name', new."parishName"
    ),
    'mass_booking:' || new."refId"
  );
  return new;
exception when others then
  raise warning 'Mass booking receipt not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_mass_booking on public.mass_bookings;
create trigger email_mass_booking
  after insert on public.mass_bookings
  for each row execute function public.email_on_mass_booking();

-- 6b. A group request approved or declined. A request voided because the
-- member moved parish says so rather than reading as a refusal.
create or replace function public.email_on_group_request_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group text;
  v_parish text;
  v_member_parish text;
begin
  if old.status = 'pending'
     and new.status in ('approved', 'rejected')
     and new.user_id is not null then
    select g.name into v_group from public.groups g where g.id = new."targetGroupId";
    select name into v_parish from public.parishes where id::text = new.parish_id::text;
    select p."parishId"::text into v_member_parish from public.profiles p where p.id = new.user_id;

    perform public.queue_email(
      'group_request_decision',
      new.user_id,
      jsonb_build_object(
        'status', new.status,
        'group_name', v_group,
        'parish_name', v_parish,
        'moved_parish', new.status = 'rejected'
          and new.parish_id is not null
          and v_member_parish is distinct from new.parish_id::text
      ),
      'group_request:' || new.id || ':' || new.status
    );
  end if;
  return new;
exception when others then
  raise warning 'Group request email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_group_request_decided on public.group_requests;
create trigger email_group_request_decided
  after update of status on public.group_requests
  for each row execute function public.email_on_group_request_decided();

-- 6c. A parish transfer approved or declined.
create or replace function public.email_on_transfer_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from text;
  v_to text;
begin
  if old.status = 'pending' and new.status in ('approved', 'rejected') then
    select name into v_from from public.parishes where id = new.from_parish_id;
    select name into v_to from public.parishes where id = new.to_parish_id;

    perform public.queue_email(
      'parish_transfer_decision',
      new.user_id,
      jsonb_build_object(
        'status', new.status,
        'from_parish', v_from,
        'to_parish', v_to,
        'note', new.decision_note,
        'decided_at', coalesce(new.decided_at, now())
      ),
      'parish_transfer:' || new.id || ':' || new.status
    );
  end if;
  return new;
exception when others then
  raise warning 'Transfer email not queued for %: %', new.id, sqlerrm;
  return new;
end;
$$;

drop trigger if exists email_transfer_decided on public.parish_transfer_requests;
create trigger email_transfer_decided
  after update of status on public.parish_transfer_requests
  for each row execute function public.email_on_transfer_decided();

-- ─────────────────────────────────────────────────────────────
-- 7. Weekly admin summary
-- ─────────────────────────────────────────────────────────────

-- One email per parish admin listing what is waiting in their queues, plus
-- the Mass intentions booked for the week ahead. Admins with nothing to
-- report get nothing. Optional: honours profiles.email_updates.
create or replace function public.queue_admin_summaries()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_week text := to_char((now() at time zone 'Africa/Lagos')::date, 'IYYY-"W"IW');
  v_queued integer := 0;
  pay_count integer;
  pay_total numeric;
  pay_currency text;
  pledge_count integer;
  group_count integer;
  transfer_count integer;
  mass_count integer;
begin
  for a in
    select p.id, p."parishId"::text as parish_id, coalesce(pa.name, p."parishName") as parish_name
    from public.profiles p
    left join public.parishes pa on pa.id::text = p."parishId"::text
    where p.role = 'parish_admin' and p."parishId" is not null
  loop
    begin
      select count(*), sum(d.amount),
             case when count(distinct d.currency) = 1 then min(d.currency) end
        into pay_count, pay_total, pay_currency
      from public.donations d
      where d.parish_id::text = a.parish_id and d.status = 'pending';

      select count(*) into pledge_count
      from public.pledges pl
      where pl.parish_id::text = a.parish_id and pl.status = 'pending';

      select count(*) into group_count
      from public.group_requests gr
      where gr.parish_id::text = a.parish_id and gr.status = 'pending';

      select count(*) into transfer_count
      from public.parish_transfer_requests tr
      where tr.from_parish_id::text = a.parish_id and tr.status = 'pending';

      select count(*) into mass_count
      from public.mass_bookings mb
      where mb.parish_id::text = a.parish_id
        and mb.date >= to_char(v_today, 'YYYY-MM-DD')
        and mb.date < to_char(v_today + 7, 'YYYY-MM-DD');

      if pay_count + pledge_count + group_count + transfer_count + mass_count = 0 then
        continue;
      end if;

      if public.queue_email(
        'admin_summary',
        a.id,
        jsonb_build_object(
          'parish_name', a.parish_name,
          'week_label', to_char(v_today, 'FMDD Mon YYYY'),
          'pending_payments', pay_count,
          'pending_total', pay_total,
          'currency', coalesce(pay_currency, '₦'),
          'pending_pledges', pledge_count,
          'group_requests', group_count,
          'transfer_requests', transfer_count,
          'upcoming_masses', mass_count
        ),
        'admin_summary:' || a.id || ':' || v_week,
        true
      ) is not null then
        v_queued := v_queued + 1;
      end if;
    exception when others then
      raise warning 'Admin summary not queued for %: %', a.id, sqlerrm;
    end;
  end loop;

  return v_queued;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 8. Retries and housekeeping
-- ─────────────────────────────────────────────────────────────

-- Re-sends emails that failed for a temporary reason, or never left because
-- the request timed out or the Vault key was missing. Resend drops repeats
-- of the same idempotency key, so a retry cannot deliver an email twice.
create or replace function public.retry_pending_emails()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id from public.email_log
    where status in ('queued', 'failed')
      and attempts < 3
      and created_at > now() - interval '2 days'
      and created_at < now() - interval '5 minutes'
      and (last_attempt_at is null or last_attempt_at < now() - interval '10 minutes')
    order by created_at
    limit 50
  loop
    perform public.dispatch_email(r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.queue_admin_summaries() from public, anon, authenticated;
revoke all on function public.retry_pending_emails() from public, anon, authenticated;

-- Monday 07:00 UTC is 08:00 in Lagos.
do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname in ('email-admin-weekly-summary', 'email-retry', 'email-log-cleanup');

  perform cron.schedule('email-admin-weekly-summary', '0 7 * * 1', 'select public.queue_admin_summaries()');
  perform cron.schedule('email-retry', '*/10 * * * *', 'select public.retry_pending_emails()');
  -- The log holds names, addresses and amounts, so it is not kept for ever.
  perform cron.schedule(
    'email-log-cleanup',
    '30 3 * * *',
    $job$delete from public.email_log where created_at < now() - interval '90 days'$job$
  );
end $$;

-- ─────────────────────────────────────────────────────────────
-- 9. Public bucket for the banner logo
-- ─────────────────────────────────────────────────────────────

-- Email clients load images over plain HTTPS without credentials, so the
-- logo needs a public URL. Upload it with: node scripts/upload-email-assets.mjs
insert into storage.buckets (id, name, public)
values ('email-assets', 'email-assets', true)
on conflict (id) do update set public = true;
