-- Saved chat history for the AI Assistant.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
--
-- The browser reads and writes these tables directly with the signed-in user's session.
-- Row Level Security limits every user to their own rows; the limits below stop anyone from
-- using the free database as bulk storage.

create table if not exists public.conversations (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  title      text        not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

create table if not exists public.messages (
  id              bigint      generated always as identity primary key,
  conversation_id uuid        not null references public.conversations (id) on delete cascade,
  user_id         uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  role            text        not null check (role in ('user', 'assistant')),
  content         text        not null check (char_length(content) between 1 and 32000),
  created_at      timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on public.messages (conversation_id, id);

-- ---------------------------------------------------------------------------
-- Row Level Security: each user sees and changes only their own data.
-- ---------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

drop policy if exists "own conversations: read"   on public.conversations;
drop policy if exists "own conversations: create" on public.conversations;
drop policy if exists "own conversations: rename" on public.conversations;
drop policy if exists "own conversations: delete" on public.conversations;

create policy "own conversations: read" on public.conversations
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own conversations: create" on public.conversations
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own conversations: rename" on public.conversations
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own conversations: delete" on public.conversations
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own messages: read"   on public.messages;
drop policy if exists "own messages: create" on public.messages;

-- Messages are append-only from the browser: no update policy, and they are deleted together
-- with their conversation (on delete cascade).
create policy "own messages: read" on public.messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own messages: create" on public.messages
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );

-- Supabase grants every new table to anon and authenticated by default. Reset that, then grant
-- only what the app uses: signed-in users only, and messages are append-only. RLS then narrows
-- access to the user's own rows.
revoke all on public.conversations, public.messages from anon, authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Limits and housekeeping (triggers run with the table owner's rights).
-- ---------------------------------------------------------------------------

-- At most 100 conversations per user, and 200 messages per conversation.
create or replace function public.enforce_chat_history_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'conversations' then
    if (select count(*) from conversations where user_id = new.user_id) >= 100 then
      raise exception 'You can keep up to 100 conversations. Delete some to start new ones.'
        using errcode = 'P0001';
    end if;
  else
    if (select count(*) from messages where conversation_id = new.conversation_id) >= 200 then
      raise exception 'This conversation is full (200 messages). Start a new chat.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_limit on public.conversations;
create trigger conversations_limit before insert on public.conversations
  for each row execute function public.enforce_chat_history_limits();

drop trigger if exists messages_limit on public.messages;
create trigger messages_limit before insert on public.messages
  for each row execute function public.enforce_chat_history_limits();

-- A new message moves its conversation to the top of the list.
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation after insert on public.messages
  for each row execute function public.touch_conversation();

-- Trigger functions are not meant to be called directly.
revoke all on function public.enforce_chat_history_limits() from public, anon, authenticated;
revoke all on function public.touch_conversation() from public, anon, authenticated;
