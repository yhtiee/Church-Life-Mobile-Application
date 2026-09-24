-- Authenticate the push webhook.
--
-- `trigger_notification_inserted` calls the send-push Edge Function through
-- pg_net. It used to forward whatever Authorization header the inserting
-- request carried, which fails for every notification the database creates
-- itself, such as a celebration wish, because there is no request header to
-- forward. Those calls arrived with an empty bearer token and were rejected.
--
-- The service role key is read from Vault instead, so the key is never written
-- into a migration and never reaches git. Store it once with:
--   node scripts/set-push-secret.mjs

create or replace function public.on_notification_inserted()
returns trigger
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

  -- A missing key must not stop the notification being saved; the member still
  -- sees it in the app, they just do not get a push.
  if service_key is null then
    raise warning 'Vault secret send_push_service_key is missing; no push sent for notification %', new.id;
    return new;
  end if;

  perform net.http_post(
    url := 'https://eivpztqeitqsmykxlwuh.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || service_key
    ),
    body := jsonb_build_object('record', row_to_json(new)),
    timeout_milliseconds := 5000
  );
  return new;
end;
$$;
