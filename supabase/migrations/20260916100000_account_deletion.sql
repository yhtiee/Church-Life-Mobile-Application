-- Account deletion, required by both app stores.
--
-- Apple (guideline 5.1.1(v)) and Google Play both require that an app which
-- lets people create an account also lets them delete it from inside the app.
-- Google additionally requires a web page where deletion can be requested.
-- The profile screen had a "Delete Account" button whose handler was empty.
--
-- What deletion does:
-- - The login account and profile are removed, and with them everything that
--   cascades from the profile: notifications, group chat messages, group and
--   parish-transfer requests, and activity history.
-- - Group memberships are removed from the member arrays.
-- - Donations, pledges and mass bookings are KEPT but detached from the
--   person. They are the parish's financial records and its schedule of Mass
--   intentions; deleting them would change parish totals and could cause an
--   intention to be missed. Both stores allow retaining data for record
--   keeping when it is disclosed, and the privacy policy says so.

-- ─────────────────────────────────────────────────────────────
-- 1. Let parish records outlive the account
-- ─────────────────────────────────────────────────────────────

-- The existing foreign keys cascade on delete. Their generated names are not
-- guaranteed, so find them rather than assume.
do $$
declare
  r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f'
      and a.attname = 'user_id'
      and c.conrelid in (
        'public.donations'::regclass,
        'public.pledges'::regclass,
        'public.mass_bookings'::regclass
      )
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.donations alter column user_id drop not null;
alter table public.pledges alter column user_id drop not null;

alter table public.donations
  add constraint donations_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;

alter table public.pledges
  add constraint pledges_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;

alter table public.mass_bookings
  add constraint mass_bookings_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;

-- ─────────────────────────────────────────────────────────────
-- 2. In-app deletion
-- ─────────────────────────────────────────────────────────────

-- The app cannot delete a login account itself; that needs elevated rights.
-- This function runs with them, but only ever acts on the caller.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  me public.profiles;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into me from public.profiles p where p.id = uid;

  -- Losing the last platform administrator would leave nobody able to appoint
  -- another, so that one case has to hand over first.
  if found and me.is_super_admin and not exists (
    select 1 from public.profiles p where p.is_super_admin and p.id <> uid
  ) then
    raise exception 'You are the only platform administrator. Give someone else platform access before deleting your account.'
      using errcode = '23514';
  end if;

  update public.groups
  set member_ids = array_remove(member_ids, uid)
  where member_ids @> array[uid];

  -- Kept for the parish's records, but no longer attributable to this person.
  update public.donations set is_anonymous = true where user_id = uid;

  -- Removes the profile and everything that cascades from it, and sets the
  -- retained records' user_id to null.
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. Web deletion requests
-- ─────────────────────────────────────────────────────────────

-- Google requires a web page where someone can ask for deletion without the
-- app installed. The website's form files a row here.
create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text,
  parish_name text,
  reason text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references public.profiles(id) on delete set null,
  constraint account_deletion_requests_email_check
    check (char_length(email) between 3 and 254 and email like '%_@_%'),
  constraint account_deletion_requests_lengths_check
    check (
      coalesce(char_length(full_name), 0) <= 120
      and coalesce(char_length(parish_name), 0) <= 160
      and coalesce(char_length(reason), 0) <= 1000
    ),
  constraint account_deletion_requests_status_check
    check (status in ('pending', 'completed', 'rejected'))
);

create index if not exists account_deletion_requests_pending_idx
  on public.account_deletion_requests (status, created_at desc);

alter table public.account_deletion_requests enable row level security;

-- Anyone may file a request, but only as a fresh pending one. Nobody outside
-- the platform administrators can read requests back, so the form cannot be
-- used to look up who has asked.
drop policy if exists "Anyone can request account deletion" on public.account_deletion_requests;
create policy "Anyone can request account deletion"
  on public.account_deletion_requests for insert
  to anon, authenticated
  with check (status = 'pending' and handled_at is null and handled_by is null);

drop policy if exists "Super admins read deletion requests" on public.account_deletion_requests;
create policy "Super admins read deletion requests"
  on public.account_deletion_requests for select
  using (public.is_super_admin());

drop policy if exists "Super admins update deletion requests" on public.account_deletion_requests;
create policy "Super admins update deletion requests"
  on public.account_deletion_requests for update
  using (public.is_super_admin())
  with check (public.is_super_admin());
