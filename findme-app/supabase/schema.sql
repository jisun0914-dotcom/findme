-- ============================================================================
-- 찾아줘 👀 (kr.findme.app) — Supabase schema v1
-- 대상: 가족이 함께 쓰는 모바일 앱 (모바일 웹 + Capacitor Android)
-- 리전: 대한민국 서울 (ap-northeast-2) 권장
--
-- 실행 방법
--   1) Supabase 대시보드 → SQL Editor → New query
--   2) 이 파일 전체를 붙여 넣고 Run
--   3) 여러 번 실행해도 안전합니다(idempotent).
--
-- 이 파일이 만드는 것
--   · houses         우리 집 (초대 코드)
--   · house_members  우리 집에 함께 쓰는 사람 (이름·색)
--   · house_rooms    방 목록 (순서)
--   · findme_items   물건 (방·자세한 위치·사진·등록한 사람)
--   · RLS            우리 집 가족만 읽고 쓰기
--   · RPC            create_house / join_house_by_code / delete_my_account
--   · Storage        비공개 버킷 findme-photos (우리 집 폴더만)
--   · Realtime       물건·방·가족 변경을 가족 폰에 바로 반영
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. 확장
-- ---------------------------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- 1. updated_at 자동 갱신
-- ---------------------------------------------------------------------------
create or replace function public.findme_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. houses — 우리 집
--    invite_code 는 가족에게 보내는 8자리 코드 (JIP-0000).
-- ---------------------------------------------------------------------------
create table if not exists public.houses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '우리 집',
  invite_code text not null unique,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. house_members — 우리 집에 함께 쓰는 사람
--    display_name 은 가족에게 보이는 이름, color_index 는 칩 색(0~5).
-- ---------------------------------------------------------------------------
create table if not exists public.house_members (
  house_id     uuid not null references public.houses (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  display_name text not null default '가족',
  color_index  integer not null default 0 check (color_index between 0 and 5),
  joined_at    timestamptz not null default now(),
  primary key (house_id, user_id)
);

create index if not exists house_members_user_idx on public.house_members (user_id);

-- ---------------------------------------------------------------------------
-- 4. house_rooms — 방 (순서대로 지도에 그립니다)
-- ---------------------------------------------------------------------------
create table if not exists public.house_rooms (
  id         uuid primary key default gen_random_uuid(),
  house_id   uuid not null references public.houses (id) on delete cascade,
  name       text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists house_rooms_house_idx on public.house_rooms (house_id, sort_order);

-- ---------------------------------------------------------------------------
-- 5. findme_items — 물건
--    한 줄 = 물건 하나. 같은 방·같은 상세 위치·같은 사진이면 앱이 한 카드로 묶습니다.
--    created_by_* 는 등록한 사람을 그대로 남겨 두는 값입니다(사람이 탈퇴해도 기록 유지).
-- ---------------------------------------------------------------------------
create table if not exists public.findme_items (
  id                 uuid primary key default gen_random_uuid(),
  house_id           uuid not null references public.houses (id) on delete cascade,
  room_id            uuid references public.house_rooms (id) on delete set null,
  name               text not null,
  detail             text,
  photo_path         text,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_by_name    text,
  created_by_color   integer check (created_by_color between 0 and 5),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists findme_items_house_idx on public.findme_items (house_id, created_at);
create index if not exists findme_items_room_idx on public.findme_items (room_id);

drop trigger if exists findme_items_touch_updated_at on public.findme_items;
create trigger findme_items_touch_updated_at
  before update on public.findme_items
  for each row execute function public.findme_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. 도우미 함수
-- ---------------------------------------------------------------------------
-- 로그인한 사람이 이 집의 가족인가? (RLS 정책에서 사용 · security definer 로 재귀 방지)
create or replace function public.findme_is_house_member(p_house uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.house_members m
    where m.house_id = p_house and m.user_id = auth.uid()
  );
$$;

-- Storage 경로의 첫 폴더가 곧 house_id 입니다: {house_id}/{파일}.jpg
create or replace function public.findme_is_house_folder(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.house_members m
    where m.user_id = auth.uid()
      and m.house_id::text = split_part(coalesce(p_name, ''), '/', 1)
  );
$$;

-- 새 초대 코드 (JIP-0000) — 겹치지 않을 때까지 다시 만듭니다.
create or replace function public.findme_make_invite_code()
returns text
language plpgsql
volatile
as $$
declare
  code text;
  tries integer := 0;
begin
  loop
    code := 'JIP-' || lpad((floor(random() * 10000))::integer::text, 4, '0');
    exit when not exists (select 1 from public.houses where upper(invite_code) = code);
    tries := tries + 1;
    if tries > 300 then
      raise exception '초대 코드를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    end if;
  end loop;
  return code;
end;
$$;

-- 새 집을 만들면 초대 코드가 자동으로 붙습니다.
create or replace function public.findme_set_invite_code()
returns trigger
language plpgsql
as $$
begin
  if new.invite_code is null or btrim(new.invite_code) = '' then
    new.invite_code := public.findme_make_invite_code();
  end if;
  return new;
end;
$$;

drop trigger if exists houses_set_invite_code on public.houses;
create trigger houses_set_invite_code
  before insert on public.houses
  for each row execute function public.findme_set_invite_code();

-- ---------------------------------------------------------------------------
-- 7. 권한 (GRANT) — 로그인 사용자만. anon 에게는 아무 권한도 주지 않습니다.
-- ---------------------------------------------------------------------------
revoke all on public.houses        from anon;
revoke all on public.house_members from anon;
revoke all on public.house_rooms   from anon;
revoke all on public.findme_items  from anon;

grant select, insert, update, delete on public.houses        to authenticated;
grant select, insert, update, delete on public.house_members to authenticated;
grant select, insert, update, delete on public.house_rooms   to authenticated;
grant select, insert, update, delete on public.findme_items  to authenticated;

-- ---------------------------------------------------------------------------
-- 8. RLS — 우리 집 가족만
-- ---------------------------------------------------------------------------
alter table public.houses        enable row level security;
alter table public.house_members enable row level security;
alter table public.house_rooms   enable row level security;
alter table public.findme_items  enable row level security;

-- houses -------------------------------------------------------------------
drop policy if exists "houses: read by member"    on public.houses;
drop policy if exists "houses: insert by creator" on public.houses;
drop policy if exists "houses: update by member"  on public.houses;
drop policy if exists "houses: delete by creator" on public.houses;

create policy "houses: read by member" on public.houses
  for select to authenticated
  using (public.findme_is_house_member(id));

create policy "houses: insert by creator" on public.houses
  for insert to authenticated
  with check (created_by = (select auth.uid()));

create policy "houses: update by member" on public.houses
  for update to authenticated
  using (public.findme_is_house_member(id))
  with check (public.findme_is_house_member(id));

create policy "houses: delete by creator" on public.houses
  for delete to authenticated
  using (created_by = (select auth.uid()));

-- house_members ------------------------------------------------------------
--  · 읽기: 같은 집 가족
--  · 쓰기(추가): 함수(join_house_by_code / create_house)만. 직접 insert 정책은 두지 않습니다.
--  · 수정: 내 행(이름·색)
--  · 삭제: 내 행(집에서 나가기)
drop policy if exists "members: read by house"   on public.house_members;
drop policy if exists "members: update self"     on public.house_members;
drop policy if exists "members: delete self"     on public.house_members;

create policy "members: read by house" on public.house_members
  for select to authenticated
  using (public.findme_is_house_member(house_id));

create policy "members: update self" on public.house_members
  for update to authenticated
  using (user_id = (select auth.uid()) and public.findme_is_house_member(house_id))
  with check (user_id = (select auth.uid()) and public.findme_is_house_member(house_id));

create policy "members: delete self" on public.house_members
  for delete to authenticated
  using (user_id = (select auth.uid()) and public.findme_is_house_member(house_id));

-- house_rooms --------------------------------------------------------------
drop policy if exists "rooms: read by house"   on public.house_rooms;
drop policy if exists "rooms: insert by house" on public.house_rooms;
drop policy if exists "rooms: update by house" on public.house_rooms;
drop policy if exists "rooms: delete by house" on public.house_rooms;

create policy "rooms: read by house" on public.house_rooms
  for select to authenticated
  using (public.findme_is_house_member(house_id));

create policy "rooms: insert by house" on public.house_rooms
  for insert to authenticated
  with check (public.findme_is_house_member(house_id));

create policy "rooms: update by house" on public.house_rooms
  for update to authenticated
  using (public.findme_is_house_member(house_id))
  with check (public.findme_is_house_member(house_id));

create policy "rooms: delete by house" on public.house_rooms
  for delete to authenticated
  using (public.findme_is_house_member(house_id));

-- findme_items -------------------------------------------------------------
drop policy if exists "items: read by house"   on public.findme_items;
drop policy if exists "items: insert by house" on public.findme_items;
drop policy if exists "items: update by house" on public.findme_items;
drop policy if exists "items: delete by house" on public.findme_items;

create policy "items: read by house" on public.findme_items
  for select to authenticated
  using (public.findme_is_house_member(house_id));

create policy "items: insert by house" on public.findme_items
  for insert to authenticated
  with check (public.findme_is_house_member(house_id));

create policy "items: update by house" on public.findme_items
  for update to authenticated
  using (public.findme_is_house_member(house_id))
  with check (public.findme_is_house_member(house_id));

create policy "items: delete by house" on public.findme_items
  for delete to authenticated
  using (public.findme_is_house_member(house_id));

-- ---------------------------------------------------------------------------
-- 9. RPC — 집 만들기 / 초대 코드로 들어가기 / 계정 삭제
-- ---------------------------------------------------------------------------
create or replace function public.create_house(p_name text, p_display_name text default null)
returns public.houses
language plpgsql
security definer
set search_path = public
as $$
declare
  hid uuid;
  h public.houses;
  nm text;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;

  nm := coalesce(nullif(btrim(p_display_name), ''),
                 nullif(auth.jwt() -> 'user_metadata' ->> 'name', ''),
                 '가족');

  insert into public.houses (name, created_by)
  values (coalesce(nullif(btrim(p_name), ''), '우리 집'), auth.uid())
  returning id into hid;

  insert into public.house_members (house_id, user_id, display_name, color_index)
  values (hid, auth.uid(), nm, 0)
  on conflict (house_id, user_id) do nothing;

  -- 기본 방 8개 (이름은 앱에서 언제든 바꿀 수 있어요)
  insert into public.house_rooms (house_id, name, sort_order) values
    (hid, '안방', 0),
    (hid, '아이방', 1),
    (hid, '거실', 2),
    (hid, '주방', 3),
    (hid, '현관', 4),
    (hid, '화장실', 5),
    (hid, '창고·베란다', 6),
    (hid, '펜트리', 7);

  select * into h from public.houses where id = hid;
  return h;
end;
$$;

create or replace function public.join_house_by_code(p_code text, p_display_name text default null)
returns public.houses
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.houses;
  nm text;
  ci integer;
  n integer;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;

  select * into h
  from public.houses
  where upper(invite_code) = upper(replace(btrim(coalesce(p_code, '')), ' ', ''));

  if h.id is null then
    raise exception '초대 코드를 찾지 못했어요. 코드를 다시 확인해 주세요.' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.house_members
    where house_id = h.id and user_id = auth.uid()
  ) then
    select count(*) into n from public.house_members where house_id = h.id;
    if n >= 12 then
      raise exception '이 집은 가족이 가득 찼어요(12명).';
    end if;

    select coalesce(max(color_index) + 1, 0) into ci
    from public.house_members where house_id = h.id;
    ci := ci % 6;

    nm := coalesce(nullif(btrim(p_display_name), ''),
                   nullif(auth.jwt() -> 'user_metadata' ->> 'name', ''),
                   '가족');

    insert into public.house_members (house_id, user_id, display_name, color_index)
    values (h.id, auth.uid(), nm, ci)
    on conflict (house_id, user_id) do nothing;
  end if;

  return h;
end;
$$;

-- 계정 삭제 — 내 계정과 내 참여 기록을 지웁니다.
-- 가족이 함께 쓰던 물건 기록은 그대로 남고, '등록한 사람' 이름도 남습니다.
-- (사진은 우리 집에 속한 기록이라 지우지 않습니다.)
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;

  delete from public.house_members where user_id = uid;

  -- findme_items.created_by_user_id / houses.created_by 는 on delete set null
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.create_house(text, text) from public;
revoke all on function public.create_house(text, text) from anon;
revoke all on function public.join_house_by_code(text, text) from public;
revoke all on function public.join_house_by_code(text, text) from anon;
revoke all on function public.delete_my_account() from public;
revoke all on function public.delete_my_account() from anon;

grant execute on function public.create_house(text, text) to authenticated;
grant execute on function public.join_house_by_code(text, text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Storage — 비공개 버킷 findme-photos
--     경로 규칙: {house_id}/{uuid}.jpg  ·  첫 폴더가 곧 우리 집 id 입니다.
--     같은 집 가족만 읽고 쓰고 지울 수 있습니다.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'findme-photos',
  'findme-photos',
  false,
  5242880,  -- 5MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

drop policy if exists "findme photos: read by house"   on storage.objects;
drop policy if exists "findme photos: insert by house" on storage.objects;
drop policy if exists "findme photos: update by house" on storage.objects;
drop policy if exists "findme photos: delete by house" on storage.objects;

create policy "findme photos: read by house" on storage.objects
  for select to authenticated
  using (bucket_id = 'findme-photos' and public.findme_is_house_folder(name));

create policy "findme photos: insert by house" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'findme-photos' and public.findme_is_house_folder(name));

create policy "findme photos: update by house" on storage.objects
  for update to authenticated
  using (bucket_id = 'findme-photos' and public.findme_is_house_folder(name))
  with check (bucket_id = 'findme-photos' and public.findme_is_house_folder(name));

create policy "findme photos: delete by house" on storage.objects
  for delete to authenticated
  using (bucket_id = 'findme-photos' and public.findme_is_house_folder(name));

-- ---------------------------------------------------------------------------
-- 11. Realtime — 가족 폰에 몇 초 안에 반영
--     (이미 들어가 있으면 조용히 넘어갑니다)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.findme_items;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.house_rooms;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.house_members;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. 확인용 (선택)
-- ---------------------------------------------------------------------------
-- select tablename, rowsecurity from pg_tables where schemaname = 'public';
-- select id, public from storage.buckets where id = 'findme-photos';
