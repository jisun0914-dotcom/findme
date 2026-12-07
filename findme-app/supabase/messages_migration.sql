-- ============================================================================
-- 찾아줘 👀 (kr.findme.app) — 가족 톡방 마이그레이션 (schema v1.1)
-- 대상: 이미 schema.sql 을 실행한 Supabase 프로젝트
--
-- 실행 방법
--   1) Supabase 대시보드 → SQL Editor → New query
--   2) 이 파일 전체를 붙여 넣고 Run
--   3) 여러 번 실행해도 안전합니다(idempotent).
--
-- 이 파일이 만드는 것
--   · house_messages  가족 톡방 메시지 (집 하나에 여러 사람, 물건 카드 첨부 가능)
--   · RLS             같은 집 가족만 읽고 쓰기 · 내 메시지만 지우기
--   · Realtime        새 메시지를 가족 폰에 바로 (앱이 폴링으로 한 번 더 받아요)
--
-- schema.sql 의 houses · house_members · findme_items 구조와 RLS 패턴을 그대로
-- 따릅니다. schema.sql 을 아직 실행하지 않았다면 먼저 그 파일을 실행해 주세요.
-- ============================================================================

create extension if not exists "pgcrypto";   -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- 1. house_messages — 가족 톡방 메시지
--    · 한 줄 = 메시지 하나
--    · item_id 가 있으면 그 물건의 위치 카드가 말풍선에 함께 붙습니다(없어도 됨)
--    · sender_name · sender_color 는 보낸 순간의 이름·색을 그대로 남깁니다
--      (사람이 이름을 바꾸거나 탈퇴해도 지난 대화는 그대로 남아요)
--    · body 는 빈 문자열일 수 있습니다(물건 카드만 보낼 때).
-- ---------------------------------------------------------------------------
create table if not exists public.house_messages (
  id           uuid primary key default gen_random_uuid(),
  house_id     uuid not null references public.houses (id) on delete cascade,
  user_id      uuid not null,
  sender_name  text not null,
  sender_color text,
  body         text not null default '',
  item_id      uuid references public.findme_items (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists house_messages_house_idx on public.house_messages (house_id, created_at);
create index if not exists house_messages_item_idx  on public.house_messages (item_id);

-- ---------------------------------------------------------------------------
-- 2. 권한 (GRANT) — 로그인 사용자만. anon 에게는 아무 권한도 주지 않습니다.
-- ---------------------------------------------------------------------------
revoke all on public.house_messages from anon;

grant select, insert, delete on public.house_messages to authenticated;

-- ---------------------------------------------------------------------------
-- 3. RLS — 우리 집 가족만
--    · 읽기: 같은 집 가족
--    · 쓰기: 같은 집 가족 + 내 이름(user_id = auth.uid())으로만
--    · 삭제: 내가 보낸 메시지만
-- ---------------------------------------------------------------------------
alter table public.house_messages enable row level security;

drop policy if exists "messages: read by house"   on public.house_messages;
drop policy if exists "messages: insert by house" on public.house_messages;
drop policy if exists "messages: delete own"      on public.house_messages;

create policy "messages: read by house" on public.house_messages
  for select to authenticated
  using (public.findme_is_house_member(house_id));

create policy "messages: insert by house" on public.house_messages
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.findme_is_house_member(house_id)
  );

create policy "messages: delete own" on public.house_messages
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.findme_is_house_member(house_id)
  );

-- ---------------------------------------------------------------------------
-- 4. Realtime — 새 메시지를 가족 폰에 몇 초 안에
--    (이미 들어가 있으면 조용히 넘어갑니다)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.house_messages;
    exception when duplicate_object then null;
    end;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. 확인용 (선택)
-- ---------------------------------------------------------------------------
-- select tablename, rowsecurity from pg_tables where tablename = 'house_messages';
-- select policyname, cmd from pg_policies where tablename = 'house_messages';
-- select schemaname, tablename from pg_publication_tables
--   where pubname = 'supabase_realtime' and tablename = 'house_messages';
