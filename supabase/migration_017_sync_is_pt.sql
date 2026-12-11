-- 시트 동기화(service role)만 workout_logs.is_pt 를 바꿀 수 있게 한다 (그 외에는 기존대로 고정). 멱등.
create or replace function public.guard_log_update() returns trigger
language plpgsql as $$
declare r text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
begin
  new.user_id := old.user_id; new.imported := old.imported; new.created_at := old.created_at;
  if r <> 'service_role' then new.is_pt := old.is_pt; end if;
  return new;
end $$;
drop trigger if exists workout_logs_guard on public.workout_logs;
create trigger workout_logs_guard before update on public.workout_logs
  for each row execute function public.guard_log_update();
