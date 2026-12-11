-- Security and behavior tests for the migrations, run by run.sh.
-- Users A and B are signed in; each check states what must happen.
\set QUIET on
\set ON_ERROR_STOP on
-- Helper: run a statement as a given user and report whether it succeeded and how many rows it touched.
create or replace function pg_temp.try(who text, uid text, stmt text) returns text language plpgsql as $$
declare n bigint; begin
  execute format('set local role %I', who);
  perform set_config('request.jwt.claim.sub', coalesce(uid, ''), true);
  execute stmt; get diagnostics n = row_count;
  reset role; return 'ok (' || n || ' rows)';
exception when others then reset role; return 'DENIED: ' || sqlerrm; end $$;

create temp table r (check_name text, result text, expected text);
\set A '''11111111-1111-1111-1111-111111111111'''
\set B '''22222222-2222-2222-2222-222222222222'''

begin;
insert into r select 'A creates conversation', pg_temp.try('authenticated', :A,
  $$insert into conversations (id, title) values ('aaaaaaaa-0000-0000-0000-000000000001', 'A chat')$$), 'ok (1 rows)';
insert into r select 'A adds message', pg_temp.try('authenticated', :A,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'user', 'hello')$$), 'ok (1 rows)';
insert into r select 'A reads own messages', pg_temp.try('authenticated', :A, $$select * from messages$$), 'ok (1 rows)';

insert into r select 'B reads A conversations', pg_temp.try('authenticated', :B, $$select * from conversations$$), 'ok (0 rows)';
insert into r select 'B reads A messages', pg_temp.try('authenticated', :B, $$select * from messages$$), 'ok (0 rows)';
insert into r select 'B renames A conversation', pg_temp.try('authenticated', :B,
  $$update conversations set title = 'hacked'$$), 'ok (0 rows)';
insert into r select 'B deletes A conversation', pg_temp.try('authenticated', :B, $$delete from conversations$$), 'ok (0 rows)';
insert into r select 'B writes into A conversation', pg_temp.try('authenticated', :B,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'user', 'x')$$), 'DENIED';
insert into r select 'B forges user_id = A', pg_temp.try('authenticated', :B,
  $$insert into conversations (user_id, title) values ('11111111-1111-1111-1111-111111111111', 'fake')$$), 'DENIED';
insert into r select 'A moves conversation to B', pg_temp.try('authenticated', :A,
  $$update conversations set user_id = '22222222-2222-2222-2222-222222222222'$$), 'DENIED';
insert into r select 'A edits a message', pg_temp.try('authenticated', :A, $$update messages set content = 'edited'$$), 'DENIED';
insert into r select 'A sends role=system', pg_temp.try('authenticated', :A,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'system', 'x')$$), 'DENIED';
insert into r select 'A sends 32001 chars', pg_temp.try('authenticated', :A,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'user', repeat('x', 32001))$$), 'DENIED';
insert into r select 'anon reads conversations', pg_temp.try('anon', null, $$select * from conversations$$), 'DENIED';
insert into r select 'user calls trigger fn', pg_temp.try('authenticated', :A,
  $$select public.touch_conversation()$$), 'DENIED';
insert into r select 'user calls quota fn', pg_temp.try('authenticated', :A,
  $$select consume_chat_quota('11111111-1111-1111-1111-111111111111', 999, 999)$$), 'DENIED';
insert into r select 'user reads quota table', pg_temp.try('authenticated', :A, $$select * from daily_chat_usage$$), 'ok (0 rows)';
insert into r select 'user writes quota table', pg_temp.try('authenticated', :A,
  $$insert into daily_chat_usage values (current_date, 'global', 0)$$), 'DENIED';
insert into r select 'A deletes a message', pg_temp.try('authenticated', :A, $$delete from messages$$), 'DENIED';
insert into r select 'backend calls quota fn', pg_temp.try('service_role', null,
  $$select consume_chat_quota('11111111-1111-1111-1111-111111111111', 50, 500)$$), 'ok (1 rows)';

-- Limits: fill the conversation to 200 messages, then one more must fail.
insert into messages (conversation_id, user_id, role, content)
  select 'aaaaaaaa-0000-0000-0000-000000000001', :A, 'assistant', 'm' || g
  from generate_series(1, 200 - (select count(*) from messages where conversation_id = 'aaaaaaaa-0000-0000-0000-000000000001')) g;
insert into r select 'A sends message 201', pg_temp.try('authenticated', :A,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'user', 'one too many')$$), 'DENIED';
insert into conversations (user_id, title)
  select :A, 'c' || g from generate_series(1, 100 - (select count(*) from conversations where user_id = :A)) g;
insert into r select 'A creates conversation 101', pg_temp.try('authenticated', :A,
  $$insert into conversations (title) values ('one too many')$$), 'DENIED';

-- New message bumps updated_at (now() is fixed inside one transaction, so start from an old value).
update conversations set updated_at = '2000-01-01' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from messages where conversation_id = 'aaaaaaaa-0000-0000-0000-000000000001' and content = 'm1';
insert into r select 'A adds a message (after cleanup)', pg_temp.try('authenticated', :A,
  $$insert into messages (conversation_id, role, content) values ('aaaaaaaa-0000-0000-0000-000000000001', 'user', 'bump')$$), 'ok (1 rows)';
insert into r select 'touch trigger bumps updated_at',
  case when (select updated_at > '2000-01-01' from conversations where id = 'aaaaaaaa-0000-0000-0000-000000000001') then 'ok' else 'no' end, 'ok';
insert into r select 'A deletes own conversation', pg_temp.try('authenticated', :A,
  $$delete from conversations where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$), 'ok (1 rows)';
insert into r select 'messages deleted with it',
  (select count(*)::text from messages where conversation_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '0';

select check_name, result,
  case when result like expected || '%' then 'PASS' else 'FAIL' end as verdict
from r;
select count(*) filter (where result not like expected || '%') as failures from r;

do $$ begin
  if exists (select 1 from r where result not like expected || '%') then
    raise exception 'database tests failed';
  end if;
end $$;
rollback;
