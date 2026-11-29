-- 010: 수업(PT) 기록의 '비고'를 트레이너만 볼 수 있게
-- 비고 = 회원에 대해 수업 때 체크할 사항, 다음 수업에 참고할 사항 (회원에게는 보이지 않는다).
-- 피드백(workout_logs.feedback)은 지금처럼 회원에게 보인다.
--  · 비고는 별도 테이블 log_trainer_notes 에 두고, RLS로 '그 기록 회원의 담당 트레이너 본인'만 읽고 쓸 수 있게 한다.
--  · 수업(PT) 기록 행(is_pt)의 workout_logs.note 에 값이 들어오면 트리거가 이 테이블로 옮기고 note 를 비운다
--    (구글 시트 가져오기처럼 note 컬럼으로 넣는 경로도 자동으로 비공개가 된다).
--  · 이미 저장된 수업(PT) 기록의 노트도 이 테이블로 옮긴다 (회원 앱에서는 더 이상 보이지 않는다).
-- migration_009 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

create table if not exists public.log_trainer_notes (
  log_id uuid primary key references public.workout_logs(id) on delete cascade,
  trainer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  note text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.log_trainer_notes enable row level security;
drop policy if exists log_trainer_notes_all on public.log_trainer_notes;
create policy log_trainer_notes_all on public.log_trainer_notes for all
  using (trainer_id = auth.uid() and exists (
    select 1 from public.workout_logs l where l.id = log_id and public.is_my_member(l.user_id)))
  with check (trainer_id = auth.uid() and exists (
    select 1 from public.workout_logs l where l.id = log_id and public.is_my_member(l.user_id)));

-- 수업(PT) 기록의 note 는 항상 비공개 테이블로 옮긴다
create or replace function public.move_trainer_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare tr uuid;
begin
  select trainer_id into tr from public.profiles where id = new.user_id;
  if tr is null then return null; end if;   -- 담당 트레이너가 없으면 그대로 둔다
  insert into public.log_trainer_notes (log_id, trainer_id, note) values (new.id, tr, new.note)
    on conflict (log_id) do update set note = excluded.note, updated_at = now();
  update public.workout_logs set note = '' where id = new.id;
  return null;
end $$;
drop trigger if exists workout_logs_move_note on public.workout_logs;
create trigger workout_logs_move_note after insert or update of note on public.workout_logs
  for each row when (new.note <> '' and new.is_pt) execute function public.move_trainer_note();

-- 이미 저장된 수업(PT) 기록의 노트를 옮긴다
insert into public.log_trainer_notes (log_id, trainer_id, note)
select l.id, p.trainer_id, l.note
from public.workout_logs l join public.profiles p on p.id = l.user_id
where l.is_pt and l.note <> '' and p.trainer_id is not null
on conflict (log_id) do nothing;
update public.workout_logs l set note = ''
where l.is_pt and l.note <> '' and exists (select 1 from public.log_trainer_notes n where n.log_id = l.id);
