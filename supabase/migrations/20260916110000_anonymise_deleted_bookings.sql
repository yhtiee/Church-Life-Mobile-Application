-- Mass bookings store the booker's name in their own column, so detaching
-- user_id on deletion still left the name on the retained record. The app
-- tells people their retained records will no longer show their name, so
-- replace it as well. The intention itself is kept: it names the people being
-- prayed for, and the parish still has to offer that Mass.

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
  update public.mass_bookings set "bookerName" = 'Former member' where user_id = uid;

  -- Removes the profile and everything that cascades from it, and sets the
  -- retained records' user_id to null.
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
