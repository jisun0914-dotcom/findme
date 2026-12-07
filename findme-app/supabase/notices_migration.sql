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
-- lines 예시 (2026-12-07 To. 칩 = 'To. 가족'(role:'all') + '함께 쓰는 가족' 명단 — 줄마다 role·by·at 을 적어요)
--   [{"kind":"role_art","arts":{"<지선 user_id>":"mom","<유안 user_id>":"girl"}},
--    {"role":"<지선 user_id>","at":"2026-12-07T01:20:00.000Z","item_id":"<사과 uuid>","name":"사과","text":"꺼내서 먹어","done":false,"done_by":null,"done_color":null},
--    {"role":"<엄마 user_id>","at":"2026-12-07T01:21:00.000Z","item_id":null,"name":null,"text":"퇴근길에 우유 사 오기","done":false,"done_by":null,"done_color":null},
--    {"role":"<유안 user_id>","at":"2026-12-07T01:22:00.000Z","item_id":null,"name":null,"text":"숙제 먼저 하기","done":true,"done_by":"유안","done_color":2}]
--   · role 은 받는 사람 — 'all'(To. 가족) 또는 house_members.user_id. 칩 이름은 display_name(집에서 부르는 호칭)입니다.
--   · by·by_name 은 쓴 사람 — 말풍선 아래 'From. 이름' 으로 보여 줍니다(없으면 예전 줄로 보고 표시하지 않아요).
--   · 푸시 알림은 받는 사람에게만: To. 이름 → 그 사람 push_tokens, To. 가족 → 작성자를 뺀 집안 모두.
--   · kind:'role_art' 한 줄은 가족이 직접 고른 캐릭터만 담습니다(엄마·아빠·아들·딸). 없으면 이름 보고 자동으로 고릅니다.
--   · 예전 줄의 role 'mom' | 'dad' | 'son' 은 명단 차례(1·2·3번째)로 읽고, role 이 없던 아주 예전 줄은 첫 사람 몫으로 읽습니다.
--   · 이제 없는 가족의 user_id 가 적힌 줄은 화면에 보이지 않습니다(지우지 않고 그대로 둡니다).
--   · at 은 그 줄을 처음 적은 시각 — 칩의 새 퀘스트 점을 이 시각으로 판단합니다.
--   · done · done_by · done_color 는 완료 체크(○ → ✅)를 누른 순간 가족 모두에게 저장됩니다.
--   · 새 SQL 마이그레이션은 필요 없습니다. 제약은 그대로 jsonb 배열인지만 봅니다.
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
