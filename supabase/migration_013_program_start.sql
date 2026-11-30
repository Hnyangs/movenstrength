-- 013: 파워빌딩 4분할 시작일(1일차). 앱이 없으면 이 기기에만 저장하므로 실행하지 않아도 동작하지만,
-- 실행하면 기기를 바꿔도 같은 주기를 이어서 쓴다. migration_012 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)
alter table public.profiles add column if not exists program_start date;
