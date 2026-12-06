-- Level-up plan, after L8: notifications about advancement name the
-- characters that received an award or levelled up. The ledger itself is
-- encrypted, so this is the only trace on the server; it goes as soon as
-- the recipient has read the notification.

create or replace function private.delete_read_advancement_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications where id = new.id;
  return null;
end;
$$;

revoke all on function private.delete_read_advancement_notification() from public, anon, authenticated;

create trigger delete_read_advancement_notification
  after update of read_at on public.notifications
  for each row
  when (old.read_at is null and new.read_at is not null
        and new.kind in ('xp_awarded', 'level_granted', 'character_leveled', 'advancement_requested'))
  execute function private.delete_read_advancement_notification();

-- Advancement notifications read before this migration
delete from public.notifications
 where read_at is not null
   and kind in ('xp_awarded', 'level_granted', 'character_leveled', 'advancement_requested');
