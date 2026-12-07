-- ============================================================================
-- 찾아줘 👀 (kr.findme.app) — 🔔 푸시 알림 토큰 마이그레이션
-- 대상: 이미 schema.sql 을 실행한 Supabase 프로젝트 (ppiidimdbncxfkdbivzc)
-- 실행: Supabase 대시보드 → SQL Editor → New query → 이 파일 전체 붙여 넣고 Run
--       여러 번 실행해도 안전합니다(idempotent).
--
-- 만드는 것
--   · push_tokens   폰 하나가 가진 FCM 토큰 한 줄 (누구 · 어느 집 · 토큰)
--   · RLS           내 토큰만 읽고 쓰고 지울 수 있어요 (남의 토큰은 볼 수 없습니다)
--
-- 쓰는 곳
--   · 앱(안드로이드): 로그인 후 알림 권한을 받고 FCM 토큰을 여기에 적습니다.
--   · Edge Function send-quest-push: 같은 집 다른 가족의 토큰을 service_role 로 읽어
--     Firebase(FCM v1)로 퀘스트 알림을 보냅니다. 오래된 토큰은 그 자리에서 지웁니다.
--
-- 한 사람이 폰을 바꾸면 토큰이 새로 생기고, 같은 폰에서 다시 로그인하면 갱신됩니다.
-- unique (user_id, token) — 같은 사람·같은 폰은 한 줄만 남습니다.
-- ============================================================================

create table if not exists public.push_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  house_id   uuid not null references public.houses (id) on delete cascade,
  token      text not null,
  platform   text not null default 'android'
             check (platform in ('android', 'ios', 'web')),
  updated_at timestamptz not null default now(),
  unique (user_id, token)
);

create index if not exists push_tokens_house_idx on public.push_tokens (house_id);

revoke all on public.push_tokens from anon;
grant select, insert, update, delete on public.push_tokens to authenticated;

alter table public.push_tokens enable row level security;

drop policy if exists "push: read own"   on public.push_tokens;
drop policy if exists "push: insert own" on public.push_tokens;
drop policy if exists "push: update own" on public.push_tokens;
drop policy if exists "push: delete own" on public.push_tokens;

create policy "push: read own" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));

-- 내 토큰이고, 그 집의 가족일 때만 적을 수 있습니다.
create policy "push: insert own" on public.push_tokens
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.findme_is_house_member(house_id));

create policy "push: update own" on public.push_tokens
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.findme_is_house_member(house_id));

create policy "push: delete own" on public.push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

-- 확인용 (선택)
-- select house_id, platform, updated_at from public.push_tokens;
