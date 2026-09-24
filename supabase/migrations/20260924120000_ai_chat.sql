-- Ask a Question: Catholic Q&A backed by the Magisterium API.
--
-- Conversations belong to one member and nobody else, not even a parish
-- administrator: someone asking about confession, marriage or a moral
-- difficulty must be able to trust that it stays private. Everything cascades
-- from the profile, so deleting an account takes the history with it.

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- The opening question, shortened, so a list of past chats is readable.
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_conversations_title_length check (char_length(title) <= 160)
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  -- Repeated from the conversation so row level security and the daily
  -- allowance can be checked without a join.
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  -- Magisterium returns the documents an answer rests on, and follow-up
  -- questions. Stored as given so the screen can show them again later.
  citations jsonb,
  related_questions jsonb,
  created_at timestamptz not null default now(),
  constraint ai_messages_content_length check (char_length(content) between 1 and 20000)
);

create index if not exists ai_conversations_user_idx
  on public.ai_conversations (user_id, updated_at desc);

create index if not exists ai_messages_conversation_idx
  on public.ai_messages (conversation_id, created_at);

-- Supports counting a member's questions in the last 24 hours.
create index if not exists ai_messages_user_recent_idx
  on public.ai_messages (user_id, created_at desc);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

-- Members see and remove their own conversations. Writes go through the
-- ask-magisterium function, which uses the service role, so no insert policy
-- is granted here: nothing can fabricate an answer that appears to come from
-- the Church's documents.
drop policy if exists "Members read their own conversations" on public.ai_conversations;
create policy "Members read their own conversations"
  on public.ai_conversations for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members delete their own conversations" on public.ai_conversations;
create policy "Members delete their own conversations"
  on public.ai_conversations for delete
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members read their own messages" on public.ai_messages;
create policy "Members read their own messages"
  on public.ai_messages for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members delete their own messages" on public.ai_messages;
create policy "Members delete their own messages"
  on public.ai_messages for delete
  to authenticated
  using (user_id = auth.uid());
