-- 012: 트레이너 연결을 해제해도 트레이너 쪽에는 그 회원의 '수업(PT) 기록' 히스토리가 남는다
--  · profiles.former_trainer_id : 연결 해제 직전의 담당 트레이너 (연결 해제 시 자동 기록)
--  · 트레이너는 연결 해제된 회원의 수업(PT)·가져온 기록만 보고 수정·삭제할 수 있다
--    (해제 이후 회원이 직접 남긴 운동 기록·인바디는 볼 수 없다. 새 수업 기록·PT 일정 등록도 불가)
--  · 회원은 트레이너가 남긴 수업(PT) 기록을 수정·삭제할 수 없다 (트레이너만)
-- migration_011 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

alter table public.profiles add column if not exists former_trainer_id uuid references public.profiles(id) on delete set null;

-- 이미 연결을 해제한 회원: PT 일정/트레이너 비고가 남아 있으면 거기서 이전 트레이너를 찾아 채운다
update public.profiles p set former_trainer_id = s.trainer_id
from (select distinct on (member_id) member_id, trainer_id from public.pt_schedules order by member_id, pt_date) s
where p.id = s.member_id and p.trainer_id is null and p.former_trainer_id is null and p.role = 'member';
update public.profiles p set former_trainer_id = n.trainer_id
from (select distinct on (l.user_id) l.user_id, t.trainer_id from public.log_trainer_notes t
      join public.workout_logs l on l.id = t.log_id order by l.user_id, t.updated_at) n
where p.id = n.user_id and p.trainer_id is null and p.former_trainer_id is null and p.role = 'member';

-- 본인 수정 보호에 former_trainer_id 추가
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') <> '1'
     and auth.uid() is not null and auth.uid() = old.id then
    new.role := old.role; new.trainer_id := old.trainer_id; new.notes := old.notes;
    new.curriculum := old.curriculum; new.trainer_code := old.trainer_code; new.email := old.email;
    new.onboarded := old.onboarded; new.member_code := old.member_code; new.is_managed := old.is_managed;
    new.former_trainer_id := old.former_trainer_id;
  end if;
  return new;
end $$;

-- 연결 / 해제: 해제하면 이전 트레이너를 former_trainer_id 에 남기고, 같은 트레이너에 다시 연결하면 지운다
create or replace function public.link_trainer(code text) returns text
language plpgsql security definer set search_path = public as $$
declare t_id uuid; t_name text;
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'member') then
    raise exception '회원 계정만 트레이너를 연결할 수 있어요';
  end if;
  select id, name into t_id, t_name from profiles where role = 'trainer' and trainer_code = trim(code);
  if t_id is null then raise exception '일치하는 트레이너 코드가 없어요'; end if;
  perform set_config('app.bypass_guard', '1', true);
  update profiles set trainer_id = t_id,
         former_trainer_id = case when former_trainer_id = t_id then null else former_trainer_id end
  where id = auth.uid();
  return t_name;
end $$;
create or replace function public.unlink_trainer() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  update profiles set former_trainer_id = coalesce(trainer_id, former_trainer_id), trainer_id = null
  where id = auth.uid() and role = 'member';
end $$;

-- 연결이 해제된 내 회원인지
create or replace function public.is_former_member(uid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = uid and former_trainer_id = auth.uid()
                  and (trainer_id is null or trainer_id <> auth.uid())) $$;

-- 프로필: 연결이 해제된 회원도 목록에 보이도록
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or trainer_id = auth.uid() or former_trainer_id = auth.uid() or id = public.my_trainer_id()
  or (public.is_trainer() and role = 'member'));

-- 운동 기록: 회원은 본인 기록 중 수업(PT)이 아닌 것만 수정·삭제, 트레이너는 담당 회원 + 해제된 회원의 수업(PT)/가져온 기록
drop policy if exists logs_select on public.workout_logs;
create policy logs_select on public.workout_logs for select using (
  user_id = auth.uid() or public.is_my_member(user_id)
  or (public.is_former_member(user_id) and (is_pt = true or imported = true)));
drop policy if exists logs_update on public.workout_logs;
create policy logs_update on public.workout_logs for update
  using ((user_id = auth.uid() and is_pt = false)
      or (public.is_my_member(user_id) and (is_pt = true or imported = true))
      or (public.is_former_member(user_id) and (is_pt = true or imported = true)))
  with check ((user_id = auth.uid() and is_pt = false)
      or (public.is_my_member(user_id) and (is_pt = true or imported = true))
      or (public.is_former_member(user_id) and (is_pt = true or imported = true)));
drop policy if exists logs_delete on public.workout_logs;
create policy logs_delete on public.workout_logs for delete using (
  (user_id = auth.uid() and is_pt = false)
  or public.is_my_member(user_id)
  or (public.is_former_member(user_id) and (is_pt = true or imported = true)));

-- 트레이너 전용 비고도 같은 범위
drop policy if exists log_trainer_notes_all on public.log_trainer_notes;
create policy log_trainer_notes_all on public.log_trainer_notes for all
  using (trainer_id = auth.uid() and exists (
    select 1 from public.workout_logs l where l.id = log_id
      and (public.is_my_member(l.user_id) or (public.is_former_member(l.user_id) and l.is_pt))))
  with check (trainer_id = auth.uid() and exists (
    select 1 from public.workout_logs l where l.id = log_id
      and (public.is_my_member(l.user_id) or (public.is_former_member(l.user_id) and l.is_pt))));
