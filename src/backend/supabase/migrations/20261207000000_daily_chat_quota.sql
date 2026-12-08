-- Daily chat quotas for the AI Assistant backend.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.daily_chat_usage (
  day     date    not null,
  subject text    not null,           -- 'user:<uuid>' or 'global'
  count   integer not null default 0,
  primary key (day, subject)
);

-- RLS on with no policies: browsers (anon/authenticated roles) can neither read nor write.
-- The backend uses the secret key, which bypasses RLS.
alter table public.daily_chat_usage enable row level security;

-- Counts one request for today (UTC) if both the user's and the global limit allow it.
-- Runs in a single transaction, so concurrent requests cannot exceed the limits.
create or replace function public.consume_chat_quota(
  p_user_id      uuid,
  p_user_limit   integer,
  p_global_limit integer
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_day     date := (now() at time zone 'utc')::date;
  v_subject text := 'user:' || p_user_id::text;
  v_user    integer;
  v_global  integer;
begin
  insert into daily_chat_usage as u (day, subject, count)
  values (v_day, v_subject, 1)
  on conflict (day, subject) do update set count = u.count + 1
    where u.count < p_user_limit
  returning u.count into v_user;

  if v_user is null or v_user > p_user_limit then
    return jsonb_build_object('allowed', false, 'reason', 'user');
  end if;

  insert into daily_chat_usage as u (day, subject, count)
  values (v_day, 'global', 1)
  on conflict (day, subject) do update set count = u.count + 1
    where u.count < p_global_limit
  returning u.count into v_global;

  if v_global is null or v_global > p_global_limit then
    -- Give the user's request back: it was refused because of the global cap.
    update daily_chat_usage set count = count - 1 where day = v_day and subject = v_subject;
    return jsonb_build_object('allowed', false, 'reason', 'global');
  end if;

  return jsonb_build_object('allowed', true, 'remaining', p_user_limit - v_user);
end;
$$;

-- Only the backend (service_role / secret key) may call it.
revoke all on function public.consume_chat_quota(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_chat_quota(uuid, integer, integer) to service_role;

-- Optional housekeeping: old rows are tiny, but you can prune them periodically with
-- delete from public.daily_chat_usage where day < current_date - 30;
