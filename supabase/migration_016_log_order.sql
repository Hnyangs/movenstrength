-- 016: 같은 날 운동 기록의 순서 (workout_logs.seq)
--  · seq 는 "그 날짜 안에서의 순서"를 뜻하는 정수 (작을수록 먼저). 앱이 저장할 때 1, 2, 3… 이어서 매기고,
--    구글 시트 연동은 시트의 행 번호를 seq 로 맞춘다. 값이 없는(null) 옛 기록은 저장 시각 → id 순으로 앞에 둔다.
--  · set_log_seq: 시트 연동(서비스 키)이 여러 기록의 seq 를 한 번에 맞출 때 쓰는 함수. 일반 로그인 사용자는 호출할 수 없다.
-- 여러 번 실행해도 안전하다.

alter table public.workout_logs add column if not exists seq integer;

create or replace function public.set_log_seq(p jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.workout_logs w
     set seq = (x->>'seq')::integer
    from jsonb_array_elements(p) as x
   where w.id = (x->>'id')::uuid and w.seq is distinct from (x->>'seq')::integer;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.set_log_seq(jsonb) from public, anon, authenticated;
grant execute on function public.set_log_seq(jsonb) to service_role;
