-- ============================================================================
-- 찾아줘 👀 (kr.findme.app) — 엄마의 퀘스트 마이그레이션
-- 대상: 이미 schema.sql 을 실행한 Supabase 프로젝트
-- 실행: Supabase 대시보드 → SQL Editor → New query → 이 파일 전체 붙여 넣고 Run
--       여러 번 실행해도 안전합니다(idempotent).
--
-- 만드는 것
--   · house_notices  집 하나에 퀘스트 한 벌 (줄마다 물건을 연결할 수 있어요)
--   · RLS            같은 집 가족만 읽고 쓰기
--   · Realtime       가족이 퀘스트를 고치면 다른 가족 폰에 바로 (앱이 20초마다 한 번 더 받아요)
--
-- lines 예시
--   [{"item_id":"<사과 uuid>","name":"사과","text":"꺼내서 먹어","done":false,"done_by":null,"done_color":null},
--    {"item_id":null,"name":null,"text":"오늘 저녁 7시에 다 같이 먹자","done":true,"done_by":"지선","done_color":0}]
--   · done · done_by · done_color 는 완료 체크(○ → ✅)를 누른 순간 가족 모두에게 저장됩니다.
-- ============================================================================

create table if not exists public.house_notices (
  house_id        uuid primary key references public.houses (id) on delete cascade,
  lines           jsonb not null default '[]'::jsonb,
  updated_by      uuid references auth.users (id) on delete set null,
  updated_by_name text,
  updated_at      timestamptz not null default now(),
  constraint house_notices_lines_array check (jsonb_typeof(lines) = 'array')
);

revoke all on public.house_notices from anon;
grant select, insert, update, delete on public.house_notices to authenticated;

alter table public.house_notices enable row level security;

drop policy if exists "notices: read by house"   on public.house_notices;
drop policy if exists "notices: insert by house" on public.house_notices;
drop policy if exists "notices: update by house" on public.house_notices;
drop policy if exists "notices: delete by house" on public.house_notices;

create policy "notices: read by house" on public.house_notices
  for select to authenticated using (public.findme_is_house_member(house_id));

create policy "notices: insert by house" on public.house_notices
  for insert to authenticated with check (public.findme_is_house_member(house_id));

create policy "notices: update by house" on public.house_notices
  for update to authenticated
  using (public.findme_is_house_member(house_id))
  with check (public.findme_is_house_member(house_id));

create policy "notices: delete by house" on public.house_notices
  for delete to authenticated using (public.findme_is_house_member(house_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.house_notices;
    exception when duplicate_object then null;
    end;
  end if;
end
$$;

-- 확인용 (선택)
-- select * from public.house_notices;
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime';
