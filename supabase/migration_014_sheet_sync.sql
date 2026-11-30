-- 014: 구글 시트 연동 (회원 한 명 = 시트 한 장)
--  · sheet_links    : 회원별 연동할 시트 주소(ID)·탭 이름·켜기/끄기·마지막 동기화 상태. 담당 트레이너가 등록/수정, 회원은 읽기만.
--  · workout_logs.sheet_hash : 마지막으로 시트와 맞춘 내용의 해시 (누가 고쳤는지 알아내는 기준). 서버(서비스 키)만 바꿀 수 있다.
--  · sheet_tombstones: 믓에서 지운 기록 목록 — 동기화가 시트의 그 행도 지운다(서버 전용).
-- 실제 동기화는 Edge Function `sheet-sync`가 5분마다 한다 (supabase/functions/sheet-sync, docs/sheet-sync-setup.md).
-- migration_013 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

create table if not exists public.sheet_links (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  sheet_id text not null check (char_length(sheet_id) between 10 and 200),
  tab_name text not null default '운동 기록' check (char_length(tab_name) between 1 and 100),
  enabled boolean not null default true,
  last_sync_at timestamptz,
  last_error text,
  last_stats jsonb,
  lock_until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.sheet_links enable row level security;
drop policy if exists sheet_links_select on public.sheet_links;
create policy sheet_links_select on public.sheet_links for select
  using (member_id = auth.uid() or public.is_my_member(member_id));
drop policy if exists sheet_links_write on public.sheet_links;
create policy sheet_links_write on public.sheet_links for all
  using (public.is_my_member(member_id)) with check (public.is_my_member(member_id));

alter table public.workout_logs add column if not exists sheet_hash text;

-- 앱(로그인 사용자)은 sheet_hash를 바꿀 수 없다 (서비스 키로 도는 동기화만 바꾼다)
create or replace function public.guard_sheet_hash() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.sheet_hash := null; else new.sheet_hash := old.sheet_hash; end if;
  end if;
  return new;
end $$;
drop trigger if exists workout_logs_sheet_hash on public.workout_logs;
create trigger workout_logs_sheet_hash before insert or update on public.workout_logs
  for each row execute function public.guard_sheet_hash();

create table if not exists public.sheet_tombstones (
  log_id uuid primary key,
  member_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.sheet_tombstones enable row level security;   -- 정책 없음 = 서비스 키만 접근

-- 시트가 연동된 회원의 기록이 지워지면 표시를 남긴다
create or replace function public.log_sheet_tombstone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.sheet_links where member_id = old.user_id) then
    insert into public.sheet_tombstones (log_id, member_id) values (old.id, old.user_id) on conflict do nothing;
  end if;
  return old;
end $$;
drop trigger if exists workout_logs_tombstone on public.workout_logs;
create trigger workout_logs_tombstone after delete on public.workout_logs
  for each row execute function public.log_sheet_tombstone();
