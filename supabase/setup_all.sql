-- 믓 Supabase 통합 설정: 새 프로젝트(dev 등)에서 이 파일 하나를 SQL Editor에 붙여넣고 Run 하면 됩니다.
-- 아래 파일을 순서대로 이어 붙인 것입니다: schema.sql, exercises.sql, migration_002_mypage_inbody.sql, migration_003_inbody_fields.sql, migration_004_social_login.sql, migration_005_trainer_tools.sql, migration_006_sheet_import.sql, migration_007_edit_consent_withdraw.sql, migration_008_level_names.sql, migration_009_account_cleanup.sql, migration_010_trainer_log_notes.sql
-- 여러 번 실행해도 안전합니다(이미 있는 것은 건너뛰거나 덮어씀). 데이터는 지우지 않습니다.
-- 이 파일은 생성물입니다. 원본 SQL을 바꾸면 CLAUDE.md의 'Environments' 항목에 적힌 명령으로 다시 만드세요.

-- ======================================================================
-- schema.sql
-- ======================================================================
-- 믓 Supabase 스키마. Supabase 대시보드 > SQL Editor에서 한 번 실행하세요.
-- (Authentication > Providers > Email 사용. 이메일 인증을 켜 두면 가입 후 인증 메일 확인이 필요합니다.)

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text not null default '',
  role text not null default 'member' check (role in ('member','trainer')),
  level text not null default '초급' check (level in ('초급','중급','고급')),
  trainer_id uuid references public.profiles(id) on delete set null,
  notes text not null default '',
  curriculum text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists profiles_email_idx on public.profiles (email);
create index if not exists profiles_trainer_idx on public.profiles (trainer_id);

create table if not exists public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  log_date date not null default current_date,
  part text not null,                    -- exercises.body_part 값 (제한 없음; 종목 목록은 supabase/exercises.sql)
  exercise text not null,
  sets jsonb not null default '[]',      -- [{"w": 60, "r": 10}, ...] (w: kg, r: reps)
  feedback text not null default '',
  is_pt boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists workout_logs_user_idx on public.workout_logs (user_id, log_date desc);

create table if not exists public.pt_schedules (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  trainer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  pt_date date not null,
  pt_time time not null,
  goal text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled','completed','canceled')),
  created_at timestamptz not null default now()
);
create index if not exists pt_member_idx on public.pt_schedules (member_id, pt_date);

-- 가입 시 auth 메타데이터(name, role, level)로 profiles 자동 생성 (이메일 인증 전에도 동작)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role, level)
  values (
    new.id, lower(new.email),
    coalesce(new.raw_user_meta_data->>'name', ''),
    case when new.raw_user_meta_data->>'role' = 'trainer' then 'trainer' else 'member' end,
    case when new.raw_user_meta_data->>'level' in ('초급','중급','고급') then new.raw_user_meta_data->>'level' else '초급' end
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS 정책이 profiles를 다시 조회할 때 재귀되지 않도록 security definer 함수 사용
create or replace function public.is_trainer() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'trainer') $$;
create or replace function public.my_trainer_id() returns uuid
language sql stable security definer set search_path = public as
$$ select trainer_id from profiles where id = auth.uid() $$;
create or replace function public.is_my_member(uid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = uid and trainer_id = auth.uid()) $$;

alter table public.profiles enable row level security;
alter table public.workout_logs enable row level security;
alter table public.pt_schedules enable row level security;

-- profiles: 본인 / 내 담당 회원 / 내 트레이너 / (트레이너가 이메일로 회원 검색)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or trainer_id = auth.uid() or id = public.my_trainer_id()
  or (public.is_trainer() and role = 'member'));
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());
-- 트레이너만 회원 프로필 수정 가능(미배정 회원을 내 회원으로 등록, 노트/커리큘럼 작성)
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update
  using (public.is_trainer() and role = 'member' and (trainer_id is null or trainer_id = auth.uid()))
  with check (role = 'member' and trainer_id = auth.uid());

-- workout_logs: 본인 기록 또는 내 담당 회원 기록
drop policy if exists logs_select on public.workout_logs;
create policy logs_select on public.workout_logs for select using (user_id = auth.uid() or public.is_my_member(user_id));
drop policy if exists logs_insert on public.workout_logs;
create policy logs_insert on public.workout_logs for insert with check (
  (user_id = auth.uid() and is_pt = false) or (public.is_my_member(user_id) and is_pt = true));
drop policy if exists logs_delete on public.workout_logs;
create policy logs_delete on public.workout_logs for delete using (user_id = auth.uid() or public.is_my_member(user_id));

-- pt_schedules: 회원은 조회만, 담당 트레이너는 관리
drop policy if exists pt_select on public.pt_schedules;
create policy pt_select on public.pt_schedules for select using (member_id = auth.uid() or trainer_id = auth.uid());
drop policy if exists pt_insert on public.pt_schedules;
create policy pt_insert on public.pt_schedules for insert with check (trainer_id = auth.uid() and public.is_my_member(member_id));
drop policy if exists pt_update on public.pt_schedules;
create policy pt_update on public.pt_schedules for update using (trainer_id = auth.uid()) with check (trainer_id = auth.uid() and public.is_my_member(member_id));
drop policy if exists pt_delete on public.pt_schedules;
create policy pt_delete on public.pt_schedules for delete using (trainer_id = auth.uid());

-- ======================================================================
-- exercises.sql
-- ======================================================================
-- 운동 종목 마스터 테이블 + 시드 데이터. Supabase SQL Editor에서 실행 (여러 번 실행해도 안전).
-- body_part: 전신, 하체, 등, 가슴, 어깨, 이두, 삼두, 복근_신전근, 필라테스, 애니멀플로우, BASIC

create table if not exists public.exercises (
  id bigint generated always as identity primary key,   -- 입력 순서 = 화면 표시 순서
  body_part text not null check (char_length(body_part) between 1 and 30),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (body_part, name)
);

alter table public.exercises enable row level security;
drop policy if exists exercises_select on public.exercises;
drop policy if exists exercises_insert on public.exercises;
-- 로그인한 사용자는 누구나 조회 / 새 종목 추가 가능 (수정·삭제는 불가)
create policy exercises_select on public.exercises for select to authenticated using (true);
create policy exercises_insert on public.exercises for insert to authenticated with check (true);

-- 앱이 전신/이두/삼두/필라테스 등 새 부위로 기록하므로 workout_logs.part의 5개 부위 제한을 해제
alter table public.workout_logs drop constraint if exists workout_logs_part_check;

insert into public.exercises (body_part, name) values
  ('전신', '케틀벨 클린&프레스'),
  ('하체', '백 스쿼트'),
  ('등', '풀업'),
  ('가슴', '푸쉬업'),
  ('어깨', '오버헤드프레스'),
  ('이두', '케이블 컬'),
  ('삼두', '케이블 푸쉬다운'),
  ('복근_신전근', '크리스 크로스'),
  ('필라테스', '체어 스완'),
  ('애니멀플로우', 'Beast Lift'),
  ('BASIC', '호흡체크'),
  ('전신', '케틀벨 런지&프레스'),
  ('하체', '백 스쿼트(스미스)'),
  ('등', '풀업(밴드)'),
  ('가슴', '벤치프레스(플랫)'),
  ('어깨', '오버헤드프레스(덤벨)'),
  ('이두', '케이블 리버스 컬'),
  ('삼두', '케이블 킥백'),
  ('복근_신전근', '원레그스트레치'),
  ('필라테스', '친인'),
  ('애니멀플로우', 'Beast Travelling'),
  ('BASIC', '테이블탑'),
  ('전신', '케틀벨 클린&스쿼트'),
  ('하체', '프론트 스쿼트'),
  ('등', '풀업(어시스트)'),
  ('가슴', '벤치프레스(인클라인)'),
  ('어깨', '숄더프레스(덤벨)'),
  ('이두', '덤벨 컬'),
  ('삼두', '오버헤드 트라이셉스 익스텐션(케이블)'),
  ('복근_신전근', '시저'),
  ('필라테스', '넥컬'),
  ('애니멀플로우', 'Loaded Beast'),
  ('BASIC', '데드버그'),
  ('전신', '바벨 클린&프레스'),
  ('하체', '프론트 스쿼트(케틀벨)'),
  ('등', '오버그립 바벨로우'),
  ('가슴', '덤벨 벤치프레스(인클라인)'),
  ('어깨', '숄더프레스(머신)'),
  ('이두', '케이블 헤머 컬'),
  ('삼두', '오버헤드 트라이셉스 익스텐션(덤벨)'),
  ('복근_신전근', '크런치'),
  ('필라테스', '컬업'),
  ('애니멀플로우', 'Beast Reach'),
  ('BASIC', '버드독'),
  ('전신', '랜드마인 스쿼트&프레스'),
  ('하체', '프론트 스쿼트(샌드백)'),
  ('등', '언더그립 바벨로우'),
  ('가슴', '덤벨 벤치프레스(플랫)'),
  ('어깨', '숄더프레스(케이블)'),
  ('이두', '덤벨 헤머 컬'),
  ('삼두', '덤벨 킥백'),
  ('복근_신전근', '플랭크'),
  ('필라테스', '헌드레드'),
  ('애니멀플로우', 'Beast Unload Wave 🌊'),
  ('BASIC', '하프레그레이즈'),
  ('전신', '렌드마인 런지&프레스'),
  ('하체', '풀 스쿼트'),
  ('등', '원암 덤벨로우'),
  ('가슴', '머신 벤치프레스(인클라인)'),
  ('어깨', '시티드 숄더프레스(덤벨)'),
  ('이두', '인클라인 덤벨 컬'),
  ('삼두', '라잉 오버헤드 트라이셉스 익스텐션'),
  ('복근_신전근', '사이드 플랭크'),
  ('필라테스', '힌지백'),
  ('애니멀플로우', 'Beast Unload'),
  ('BASIC', '덩키킥'),
  ('전신', '샌드백 클린&스쿼트'),
  ('하체', 'V 스쿼트'),
  ('등', '덤벨로우'),
  ('가슴', '머신 벤치프레스(플랫)'),
  ('어깨', '시티드 숄더프레스(바벨)'),
  ('이두', '바벨컬'),
  ('삼두', '벤치 딥스'),
  ('복근_신전근', '슈퍼맨'),
  ('필라테스', '리포머 - 스쿼트'),
  ('애니멀플로우', 'Beast Scorpion🦂 reach'),
  ('BASIC', '버드독(오버헤드)'),
  ('전신', '덤벨 스쿼트&프레스'),
  ('하체', '불가리안 스플릿 스쿼트'),
  ('등', '암풀다운'),
  ('가슴', '스미스 벤치프레스(인클라인)'),
  ('어깨', '시티드 숄더프레스(스미스)'),
  ('이두', '리버스컬'),
  ('복근_신전근', '4point 로테이션'),
  ('필라테스', '리포머 - 원암오버헤드프레스'),
  ('애니멀플로우', 'Crocodile🐊 Crawl'),
  ('BASIC', '4point 힙힌지'),
  ('전신', '스쿼트&프레스'),
  ('하체', '점프 불가리안 스플릿 스쿼트'),
  ('등', '티바로우(랜드마인)'),
  ('가슴', '스미스 벤치프레스(플랫)'),
  ('어깨', '원암 케틀벨 숄더프레스'),
  ('복근_신전근', 'AB슬라이드'),
  ('필라테스', '리포머 - 스플릿 스쿼트'),
  ('애니멀플로우', 'Crab reach'),
  ('BASIC', '스텐딩 힙힌지'),
  ('전신', '윈드밀'),
  ('하체', '점프 스쿼트'),
  ('등', '티바로우(머신)'),
  ('가슴', '딥스'),
  ('어깨', '원암 리버스 케틀벨 숄더프레스'),
  ('복근_신전근', '트위스트 크런치'),
  ('필라테스', '리포머 - 원암 체스트 프레스'),
  ('BASIC', '닐링 힙힌지'),
  ('전신', '점핑잭'),
  ('하체', '피스톨 스쿼트'),
  ('등', '시티드 로우(언더그립)'),
  ('가슴', '딥스(어시스트)'),
  ('어깨', '비하인드 넥 프레스'),
  ('복근_신전근', '행잉 레그레이즈'),
  ('필라테스', '포트데브라'),
  ('BASIC', '벤치 힙힌지'),
  ('전신', '버피테스트'),
  ('하체', '맨몸 스쿼트'),
  ('등', '시티드 로우(오버그립)'),
  ('가슴', '펙덱플라이'),
  ('어깨', '비하인드 넥 프레스(머신)'),
  ('복근_신전근', '리버스 크런치'),
  ('필라테스', '바렐 - 풀 스완'),
  ('BASIC', '시티드 힙힌지'),
  ('전신', '하이니'),
  ('하체', '스플릿 스쿼트'),
  ('등', '시티드 로우(뉴트럴그립)'),
  ('가슴', '풀 오버'),
  ('어깨', '비하인드 넥 프레스(스미스)'),
  ('복근_신전근', '더블레그스트레치'),
  ('필라테스', '리포머 - 투 풋바 힙힌지'),
  ('BASIC', '하프닐링 힙힌지'),
  ('전신', '사이드 점프'),
  ('하체', '스플릿 스쿼트(스미스)'),
  ('등', '원암 시티드 로우'),
  ('가슴', '케이블플라이'),
  ('어깨', '리버스펙덱플라이'),
  ('복근_신전근', '레그레이즈'),
  ('필라테스', '리포머 - 투 스트랩 힙힌지'),
  ('BASIC', '프레첼스트레칭'),
  ('전신', '사이드 스텝'),
  ('하체', '스플릿 스쿼트(덤벨)'),
  ('등', '랫풀다운(오버그립)'),
  ('가슴', '케이블플라이(하이)'),
  ('어깨', '케이블 플라이'),
  ('복근_신전근', '팔로프 프레스'),
  ('필라테스', '체어 - 힙힌지&페달프레스'),
  ('BASIC', '프로그 스퀴즈'),
  ('전신', '암워킹'),
  ('하체', '와이드스쿼트'),
  ('등', '랫풀다운(언더그립)'),
  ('가슴', '케이블플라이(로우)'),
  ('어깨', '페이스풀'),
  ('복근_신전근', '토터치 크런치'),
  ('필라테스', '캐딜락 - 스텐딩 힙힌지'),
  ('BASIC', '스카풀라 무브먼트(굴곡)'),
  ('전신', '서전트'),
  ('하체', '와이드스쿼트(케틀벨)'),
  ('등', '랫풀다운(클로즈그립)'),
  ('가슴', '체스트 프레스(오버그립)'),
  ('어깨', '사레레(덤벨)'),
  ('복근_신전근', '스태빌리티 볼 롤 아웃'),
  ('필라테스', '캐딜락 - 풀업'),
  ('BASIC', '스카풀라 무브먼트(외전)'),
  ('전신', '제자리 점프'),
  ('하체', '원레그 스쿼트'),
  ('등', '랫풀다운(뉴트럴그립)'),
  ('가슴', '체스트 프레스(뉴트럴그립)'),
  ('어깨', '사레레(케이블)'),
  ('복근_신전근', '스태빌리티 볼 익스체인지'),
  ('필라테스', '체어 - 포워드 런지'),
  ('BASIC', '전거근 운동(비고)'),
  ('전신', '스텝업'),
  ('하체', '사이드런지'),
  ('등', '랫풀다운(맥그립)'),
  ('가슴', '웨이브 푸시업'),
  ('어깨', '사이드라잉 사레레'),
  ('복근_신전근', '코펜하겐 플랭크'),
  ('필라테스', '바렐 - 라운드백'),
  ('BASIC', '크램쉘'),
  ('전신', '플랭크'),
  ('하체', '사이드런지(케틀벨)'),
  ('등', '랫풀다운(와이드 맥그립)'),
  ('가슴', '덤벨 플라이(플랫)'),
  ('어깨', '벤레레'),
  ('복근_신전근', 'v-up'),
  ('필라테스', '바렐 - 라운드백(PRE)'),
  ('BASIC', '리버스 크램쉘'),
  ('전신', '플랭크 케틀벨 로우'),
  ('하체', '스쿼트&런지'),
  ('등', '풀오버'),
  ('가슴', '덤벨 플라이(인클라인)'),
  ('어깨', '케이블 리버스 플라이(투암)'),
  ('복근_신전근', '스타피쉬 사이드 플랭크'),
  ('필라테스', '바렐 - 프론 스완'),
  ('BASIC', '밴디드 백 펄스'),
  ('전신', '플랭크 패쓰쓰루'),
  ('하체', '리버스 런지'),
  ('등', '루마니안 데드리프트'),
  ('가슴', '체스트 프레스(케이블)'),
  ('어깨', '케이블 리버스 플라이(원암)'),
  ('필라테스', '캐딜락 - 핸드스트랩 하프닐링 프레스'),
  ('BASIC', '밴디드 프론트 펄스'),
  ('전신', '플랭크 숄더탭'),
  ('하체', '컬시 런지'),
  ('등', '하이로우(머신)'),
  ('어깨', '스키점프'),
  ('필라테스', '바렐 - 오블리크 플렉션'),
  ('BASIC', 'Y밸런스'),
  ('전신', '플랭크 푸시업'),
  ('하체', '3D 런지'),
  ('등', '로터리 렛풀다운'),
  ('어깨', '프론트 레이즈(덤벨)'),
  ('필라테스', '롤바 - 리버스 노르딕 컬'),
  ('BASIC', 'T레이즈'),
  ('전신', '마운틴클라이밍'),
  ('하체', '워킹런지'),
  ('등', '롱풀(머신)'),
  ('어깨', '프론트 레이즈(케이블)'),
  ('필라테스', '리포머 - 투 스트렙 하프닐링 로테이션'),
  ('BASIC', 'Y레이즈'),
  ('전신', '케틀벨 클린'),
  ('하체', '컨벤셔널 데드리프트'),
  ('등', '암풀다운(로프)'),
  ('어깨', '플랭크 돌핀'),
  ('필라테스', '리포머 - 투 풋바 하프닐링 로테이션'),
  ('BASIC', 'W레이즈'),
  ('전신', '샌드백 클린'),
  ('하체', '루마니안 데드리프트'),
  ('등', '인버티드 로우'),
  ('어깨', '시티드 OARK S.P'),
  ('필라테스', '트라페즈 - 힙브릿지'),
  ('BASIC', '코브라'),
  ('전신', '원레그 하이니'),
  ('하체', '원레그 데드리프트'),
  ('등', '케틀벨 로우'),
  ('어깨', 'K.B HALO'),
  ('필라테스', '트라페즈 - 원레그 힙브릿지'),
  ('BASIC', '원레그 스텐딩'),
  ('전신', '런지'),
  ('하체', '원레그 데드리프트(스미스)'),
  ('등', '케이블 로우'),
  ('어깨', '아놀드 프레스'),
  ('필라테스', '트라페즈 - 힙브릿지+컬'),
  ('BASIC', '하프닐링 월 푸시'),
  ('전신', '파머스 캐리'),
  ('하체', '케틀벨 루마니안 데드리프트'),
  ('등', '밴디드 로우'),
  ('어깨', '오버헤드슈러그'),
  ('필라테스', '롤바 - 원암 원레그 데드리프트'),
  ('BASIC', '4point 펠빅로테이션'),
  ('전신', '스텝박스 - 점프 스쿼트'),
  ('하체', '샌드백 루마니안 데드리프트'),
  ('등', '페이크 풀업'),
  ('어깨', '덤벨 슈러그'),
  ('필라테스', '롤바 - 체스트 프레스'),
  ('BASIC', '펠빅 무브먼트'),
  ('전신', '스텝박스 - 로테이션 점프 스쿼트'),
  ('하체', '케틀벨 컨벤셔널 데드리프트'),
  ('등', '매달리기'),
  ('어깨', '바벨 슈러그'),
  ('필라테스', '바렐 - 스트레치 시리즈'),
  ('BASIC', '4point 스쿼트'),
  ('전신', '스텝박스 - 다운 점프 스쿼트'),
  ('하체', '샌드백 컨벤셔널 데드리프트'),
  ('어깨', '업라이트 로우'),
  ('필라테스', '바렐 - 벤트니'),
  ('BASIC', '푸쉬업플러스'),
  ('전신', '플랭크 니킥'),
  ('하체', '스티프데드리프트(덤벨)'),
  ('어깨', '스캡션'),
  ('필라테스', '롤바 - 롤업&롤다운'),
  ('BASIC', '사이드라잉 힙 모빌리티'),
  ('전신', '플랭크 트위스트'),
  ('하체', '스티프데드리프트(스미스)'),
  ('어깨', '팬듈럼'),
  ('필라테스', '리포머 - 체스트 플라이'),
  ('BASIC', '유산소'),
  ('전신', '런지&프레스'),
  ('하체', '레그프레스'),
  ('필라테스', '롤바 - 닐링힙힌지'),
  ('BASIC', '라잉 레그익스텐션'),
  ('전신', '레니게이드 로우'),
  ('하체', '레그컬'),
  ('필라테스', '캐딜락 - 스쿼트'),
  ('BASIC', '라잉 레그컬'),
  ('전신', 'PHA [상하지 교차 시스템]'),
  ('하체', '시티드 레그컬'),
  ('필라테스', '리포머 - 카프레이즈'),
  ('BASIC', '머메이드 힙힌지'),
  ('전신', '데빌 프레스'),
  ('하체', '노르딕컬'),
  ('필라테스', '리포머 - 힙브릿지'),
  ('BASIC', '포포지션 스트레칭'),
  ('전신', '플랭크 버드독'),
  ('하체', '레그익스텐션'),
  ('필라테스', '리포머 - 풋 스트랩 버드독'),
  ('BASIC', '스완 스트레칭'),
  ('전신', 'HIIT[고강도 인터벌 트레이닝]'),
  ('하체', '아웃타이'),
  ('필라테스', '리포머 - 플랭크'),
  ('BASIC', '머메이드 사이드 스트레칭'),
  ('전신', '스키어'),
  ('하체', '이너타이'),
  ('필라테스', '리포머 - 사이드플랭크'),
  ('BASIC', '하프닐링 로테이션'),
  ('전신', '점프 런지'),
  ('하체', '힙쓰러스트'),
  ('필라테스', '리포머 - 덩키킥'),
  ('BASIC', '케이블 데드리프트'),
  ('전신', '슬레드'),
  ('하체', '힙쓰러스트(머신)'),
  ('필라테스', '리포머 - 스완'),
  ('BASIC', '시티드 내전근 스트레칭'),
  ('전신', '로잉'),
  ('하체', '힙쓰러스트(스미스)'),
  ('필라테스', '롤업&롤다운'),
  ('BASIC', '폼롤러[비고]'),
  ('전신', '하이풀'),
  ('하체', '원레그 힙쓰러스트'),
  ('필라테스', '머메이드 스트레치'),
  ('BASIC', '스트레칭[비고]'),
  ('전신', '스파이더점프'),
  ('하체', '힙프레스'),
  ('필라테스', '체어 - 카프레이즈'),
  ('BASIC', '회전근개 운동[비고]'),
  ('전신', '배틀로프'),
  ('하체', '케틀벨 스윙'),
  ('필라테스', '체어 - 러닝'),
  ('BASIC', '힐업'),
  ('전신', '스내치'),
  ('하체', '케틀벨 스윙&스쿼트'),
  ('필라테스', '체어 - 롤다운&페달프레스'),
  ('BASIC', '밴디드 스윙'),
  ('전신', '불가리안 백 스윙'),
  ('하체', '플로어 카프레이즈'),
  ('필라테스', '티저'),
  ('BASIC', '캣카우'),
  ('하체', '스텝박스 카프레이즈'),
  ('필라테스', '체어 - 벤트니 스트레치'),
  ('BASIC', '4point 넥무브먼트'),
  ('하체', '원레그 카프레이즈'),
  ('필라테스', '체어 - 사이드 밴드'),
  ('BASIC', '넥 무브먼트'),
  ('하체', '힙익스텐션'),
  ('필라테스', '체어 - 시티드 페달프레스'),
  ('하체', '힙브릿지'),
  ('필라테스', '바렐 - 홀스백'),
  ('하체', '프로그 스쿼트'),
  ('필라테스', '체어 - 풀업'),
  ('하체', '원레그 힙브릿지'),
  ('필라테스', '리포머 - 롱토르소'),
  ('하체', 'S.S RDL'),
  ('필라테스', '리포머 - 엘리펀트'),
  ('하체', 'W-U 풀스퀏 / 발목스트레칭'),
  ('필라테스', '리포머 - 크런치'),
  ('하체', 'W-U 리자드 포즈 스트레칭'),
  ('필라테스', '바렐 - 사이드밴드'),
  ('하체', '힙에어플레인'),
  ('하체', '오버헤드스쿼트'),
  ('하체', '트랩바 데드리프트'),
  ('하체', '트랩바 스쿼트'),
  ('하체', '핵 스쿼트'),
  ('하체', '짐볼 힙브릿지'),
  ('하체', '짐볼 레그컬'),
  ('하체', 'W-U 피죤 스트레칭'),
  ('하체', '리버스 하이퍼'),
  ('하체', '사이드킥'),
  ('하체', '뎁스 점프'),
  ('하체', '원레그 케틀벨 스윙'),
  ('하체', '월 스쿼트'),
  ('하체', '시티드 레그프레스'),
  ('하체', '닐링스쿼트(스미스)'),
  ('하체', '힙하이크'),
  ('하체', '스모 컨벤셔널 데드리프트'),
  ('하체', '포워드 런지'),
  ('하체', '몬스터 워크'),
  ('하체', '크랩 워크'),
  ('하체', '케이블 킥백'),
  ('하체', '스패니쉬 스쿼트')
on conflict (body_part, name) do nothing;

-- ======================================================================
-- migration_002_mypage_inbody.sql
-- ======================================================================
-- 002: 마이페이지(내 정보) · 강사 코드 연결 · 인바디 · PT 신청 · 운동 노트
-- schema.sql / exercises.sql 실행 후, Supabase SQL Editor에서 전체를 한 번 실행하세요. (여러 번 실행해도 안전)

-- 1) 내 정보 컬럼 + 트레이너 코드
alter table public.profiles add column if not exists goal text not null default '';
alter table public.profiles add column if not exists height_cm numeric;
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists start_weight numeric;
alter table public.profiles add column if not exists gender text not null default '';
alter table public.profiles add column if not exists trainer_code text;
create unique index if not exists profiles_trainer_code_key on public.profiles (trainer_code) where trainer_code is not null;

-- 2) 운동 기록 노트(트레이너 수업 메모 / 개인 메모)
alter table public.workout_logs add column if not exists note text not null default '';

-- 3) PT 신청 상태(requested) 추가
alter table public.pt_schedules drop constraint if exists pt_schedules_status_check;
alter table public.pt_schedules add constraint pt_schedules_status_check
  check (status in ('requested','scheduled','completed','canceled'));

-- 4) 인바디 기록
create table if not exists public.inbody_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  measured_on date not null default current_date,
  weight numeric,      -- 체중 kg
  muscle numeric,      -- 골격근량 kg
  fat_pct numeric,     -- 체지방률 %
  note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists inbody_user_idx on public.inbody_records (user_id, measured_on desc);
alter table public.inbody_records enable row level security;
drop policy if exists inbody_select on public.inbody_records;
drop policy if exists inbody_insert on public.inbody_records;
drop policy if exists inbody_delete on public.inbody_records;
create policy inbody_select on public.inbody_records for select using (user_id = auth.uid() or public.is_my_member(user_id));
create policy inbody_insert on public.inbody_records for insert with check (user_id = auth.uid() or public.is_my_member(user_id));
create policy inbody_delete on public.inbody_records for delete using (user_id = auth.uid() or public.is_my_member(user_id));

-- 5) 본인 프로필 수정 허용 + 민감 컬럼 보호
--    본인이 직접 바꿀 수 있는 건 이름·숙련도·목표·키·생년월일·시작체중·성별뿐.
--    역할/담당 트레이너/노트/커리큘럼/코드는 아래 트리거가 원래 값으로 되돌림 (강사 연결은 link_trainer RPC로만)
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') <> '1'
     and auth.uid() is not null and auth.uid() = old.id then
    new.role := old.role; new.trainer_id := old.trainer_id; new.notes := old.notes;
    new.curriculum := old.curriculum; new.trainer_code := old.trainer_code; new.email := old.email;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- 6) 트레이너 코드 발급(4자리) / 회원의 강사 연결·해제
create or replace function public.my_trainer_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text; tries int := 0;
begin
  if not public.is_trainer() then return null; end if;
  select trainer_code into c from profiles where id = auth.uid();
  if c is not null then return c; end if;
  perform set_config('app.bypass_guard', '1', true);
  loop
    c := lpad(floor(random() * 10000)::int::text, 4, '0');
    begin
      update profiles set trainer_code = c where id = auth.uid();
      return c;
    exception when unique_violation then
      tries := tries + 1; if tries > 50 then raise; end if;
    end;
  end loop;
end $$;

create or replace function public.link_trainer(code text) returns text
language plpgsql security definer set search_path = public as $$
declare t_id uuid; t_name text;
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'member') then
    raise exception '회원 계정만 강사를 연결할 수 있어요';
  end if;
  select id, name into t_id, t_name from profiles where role = 'trainer' and trainer_code = trim(code);
  if t_id is null then raise exception '일치하는 강사 코드가 없어요'; end if;
  perform set_config('app.bypass_guard', '1', true);
  update profiles set trainer_id = t_id where id = auth.uid();
  return t_name;
end $$;

create or replace function public.unlink_trainer() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  update profiles set trainer_id = null where id = auth.uid() and role = 'member';
end $$;

revoke execute on function public.my_trainer_code() from public, anon;
revoke execute on function public.link_trainer(text) from public, anon;
revoke execute on function public.unlink_trainer() from public, anon;
grant execute on function public.my_trainer_code() to authenticated;
grant execute on function public.link_trainer(text) to authenticated;
grant execute on function public.unlink_trainer() to authenticated;

-- 7) 회원의 PT 신청 / 신청 취소
drop policy if exists pt_member_request on public.pt_schedules;
create policy pt_member_request on public.pt_schedules for insert
  with check (member_id = auth.uid() and status = 'requested' and trainer_id = public.my_trainer_id());
drop policy if exists pt_member_cancel on public.pt_schedules;
create policy pt_member_cancel on public.pt_schedules for update
  using (member_id = auth.uid() and status = 'requested')
  with check (member_id = auth.uid() and status = 'canceled');

-- ======================================================================
-- migration_003_inbody_fields.sql
-- ======================================================================
-- 003: 인바디에 체지방량 · 내장지방레벨 추가 (구글 시트 InBody 탭과 같은 입력 항목)
-- migration_002 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)
alter table public.inbody_records add column if not exists fat_mass numeric;      -- 체지방량 kg
alter table public.inbody_records add column if not exists visceral_fat numeric;  -- 내장지방레벨

-- ======================================================================
-- migration_004_social_login.sql
-- ======================================================================
-- 004: 소셜 로그인(카카오·구글) 첫 가입 처리
-- migration_002 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)
--
-- 소셜 가입은 이름·역할·숙련도를 가입 폼으로 받지 못하므로,
-- 프로필을 onboarded = false 로 만들고 앱의 첫 화면에서 complete_onboarding RPC로 한 번만 입력받는다.

-- 1) 온보딩 여부 (기존 회원은 모두 완료 상태)
alter table public.profiles add column if not exists onboarded boolean not null default true;

-- 2) 가입 트리거: 소셜 메타데이터(full_name, nickname 등)에서도 이름을 가져오고,
--    이메일 가입이 아니면 onboarded = false
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, email, name, role, level, onboarded)
  values (
    new.id, lower(new.email),
    coalesce(nullif(m->>'name', ''), nullif(m->>'full_name', ''), nullif(m->>'nickname', ''),
             nullif(m->>'preferred_username', ''), nullif(m->>'user_name', ''), ''),
    case when m->>'role' = 'trainer' then 'trainer' else 'member' end,
    case when m->>'level' in ('초급','중급','고급') then m->>'level' else '초급' end,
    coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email'
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3) 본인 수정 보호에 onboarded 추가 (스스로 온보딩을 다시 열어 역할을 바꾸지 못하게)
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') <> '1'
     and auth.uid() is not null and auth.uid() = old.id then
    new.role := old.role; new.trainer_id := old.trainer_id; new.notes := old.notes;
    new.curriculum := old.curriculum; new.trainer_code := old.trainer_code; new.email := old.email;
    new.onboarded := old.onboarded;
  end if;
  return new;
end $$;

-- 4) 첫 소셜 가입 시 한 번만: 이름 · 역할 · 숙련도 등록
create or replace function public.complete_onboarding(p_name text, p_role text, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and onboarded = false) then
    raise exception '이미 가입 정보가 등록돼 있어요';
  end if;
  if coalesce(trim(p_name), '') = '' or p_role not in ('member','trainer') or p_level not in ('초급','중급','고급') then
    raise exception '이름, 역할, 숙련도를 확인해주세요';
  end if;
  perform set_config('app.bypass_guard', '1', true);
  update profiles set name = trim(p_name), role = p_role, level = p_level, onboarded = true where id = auth.uid();
end $$;
revoke execute on function public.complete_onboarding(text, text, text) from public, anon;
grant execute on function public.complete_onboarding(text, text, text) to authenticated;

-- ======================================================================
-- migration_005_trainer_tools.sql
-- ======================================================================
-- 005: 트레이너 도구
--   · 회원 고유코드 (동명이인 구분)       · 앱을 쓰지 않는 회원(이메일 없음)을 트레이너가 직접 등록
--   · 이름/코드/이메일로 회원 검색        · 트레이너 프로필(센터명·경력·전문 분야·소개)
--   · 트레이너 노트를 회원에게 비공개로 (member_notes 테이블로 이동)
-- migration_004 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

-- 1) 트레이너 프로필
alter table public.profiles add column if not exists center_name text not null default '';
alter table public.profiles add column if not exists career text not null default '';
alter table public.profiles add column if not exists specialty text not null default '';
alter table public.profiles add column if not exists bio text not null default '';

-- 2) 회원 고유코드 + 앱 미사용(관리형) 회원
alter table public.profiles add column if not exists member_code text;
alter table public.profiles add column if not exists is_managed boolean not null default false;
create unique index if not exists profiles_member_code_key on public.profiles (member_code) where member_code is not null;
-- 관리형 회원은 로그인 계정(auth.users)이 없으므로 profiles.id 의 auth.users 외래키를 푼다
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();

create or replace function public.gen_member_code() returns text
language plpgsql as $$
declare c text;
begin
  loop
    c := 'M' || lpad(floor(random() * 1000000)::int::text, 6, '0');
    exit when not exists (select 1 from public.profiles where member_code = c);
  end loop;
  return c;
end $$;

create or replace function public.set_member_code() returns trigger
language plpgsql as $$
begin
  if new.role = 'member' and new.member_code is null then new.member_code := public.gen_member_code(); end if;
  return new;
end $$;
drop trigger if exists profiles_member_code on public.profiles;
create trigger profiles_member_code before insert or update of role on public.profiles
  for each row execute function public.set_member_code();

do $$ declare r record; begin
  for r in select id from public.profiles where role = 'member' and member_code is null loop
    update public.profiles set member_code = public.gen_member_code() where id = r.id;
  end loop;
end $$;

-- 3) 본인 수정 보호에 member_code, is_managed 추가 (004의 onboarded 포함)
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') <> '1'
     and auth.uid() is not null and auth.uid() = old.id then
    new.role := old.role; new.trainer_id := old.trainer_id; new.notes := old.notes;
    new.curriculum := old.curriculum; new.trainer_code := old.trainer_code; new.email := old.email;
    new.onboarded := old.onboarded; new.member_code := old.member_code; new.is_managed := old.is_managed;
  end if;
  return new;
end $$;

-- 4) 트레이너가 앱 미사용 회원을 직접 등록 (이메일 없이, 고유코드 자동 부여)
create or replace function public.create_managed_member(p_name text, p_level text default '초급')
returns public.profiles
language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_trainer() then raise exception '트레이너만 회원을 등록할 수 있어요'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception '이름을 입력해주세요'; end if;
  insert into profiles (id, email, name, role, level, trainer_id, is_managed, onboarded)
  values (gen_random_uuid(), null, trim(p_name), 'member',
          case when p_level in ('초급','중급','고급') then p_level else '초급' end, auth.uid(), true, true)
  returning * into r;
  return r;
end $$;

-- 5) 회원 검색: 이름(부분 일치) · 회원코드 · 이메일. 이메일은 가려서 돌려준다.
--    다른 트레이너의 관리형 회원은 보이지 않는다.
create or replace function public.search_members(q text)
returns table (id uuid, name text, member_code text, level text, email_hint text, is_managed boolean, trainer_state text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.member_code, p.level,
         case when coalesce(p.email, '') = '' or p.email like '%@naver.invalid' then null
              else regexp_replace(p.email, '^(.{2})[^@]*', '\1***') end,
         p.is_managed,
         case when p.trainer_id = auth.uid() then 'mine' when p.trainer_id is null then 'none' else 'other' end
  from profiles p
  where public.is_trainer() and p.role = 'member' and length(trim(q)) >= 1
    and not (p.is_managed and p.trainer_id is distinct from auth.uid())
    and (p.name ilike '%' || trim(q) || '%' or upper(p.member_code) = upper(trim(q)) or lower(p.email) = lower(trim(q)))
  order by (p.trainer_id = auth.uid()) desc nulls last, p.name
  limit 20
$$;

revoke execute on function public.create_managed_member(text, text) from public, anon;
revoke execute on function public.search_members(text) from public, anon;
grant execute on function public.create_managed_member(text, text) to authenticated;
grant execute on function public.search_members(text) to authenticated;

-- 6) 트레이너 노트 비공개: 회원 본인은 읽지 못하는 별도 테이블 (트레이너별로 따로 보관)
create table if not exists public.member_notes (
  member_id uuid not null references public.profiles(id) on delete cascade,
  trainer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  notes text not null default '',
  curriculum text not null default '',
  updated_at timestamptz not null default now(),
  primary key (member_id, trainer_id)
);
alter table public.member_notes enable row level security;
drop policy if exists member_notes_all on public.member_notes;
create policy member_notes_all on public.member_notes for all
  using (trainer_id = auth.uid() and public.is_my_member(member_id))
  with check (trainer_id = auth.uid() and public.is_my_member(member_id));

-- 기존 profiles 의 노트를 옮기고 회원이 읽을 수 있던 자리는 비운다
insert into public.member_notes (member_id, trainer_id, notes, curriculum)
select id, trainer_id, notes, curriculum from public.profiles
where trainer_id is not null and (notes <> '' or curriculum <> '')
on conflict (member_id, trainer_id) do nothing;
update public.profiles set notes = '', curriculum = '' where notes <> '' or curriculum <> '';

-- ======================================================================
-- migration_006_sheet_import.sql
-- ======================================================================
-- 006: 구글 시트 운동 기록 가져오기 (회원코드로 매핑)
-- 트레이너가 앱에서 시트 CSV를 올리면 회원코드의 회원에게 기록이 들어간다.
-- 시트에는 PT 기록과 회원 개인 운동이 섞여 있으므로, 트레이너가 담당 회원에게 PT가 아닌 기록도
-- "가져온 기록(imported)"으로는 넣을 수 있게 정책을 넓힌다. (일반 입력은 기존 규칙 그대로)
-- migration_005 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

alter table public.workout_logs add column if not exists imported boolean not null default false;

drop policy if exists logs_insert on public.workout_logs;
create policy logs_insert on public.workout_logs for insert with check (
  (user_id = auth.uid() and is_pt = false)
  or (public.is_my_member(user_id) and (is_pt = true or imported = true))
);

-- ======================================================================
-- migration_007_edit_consent_withdraw.sql
-- ======================================================================
-- 007: 운동 기록 수정 · 약관 동의 기록(만 14세 미만은 보호자 동의) · 회원 탈퇴
-- migration_006 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

-- 1) 운동 기록 수정
--    회원: 본인 기록 중 PT가 아닌 것 / 트레이너: 담당 회원의 PT 기록·가져온 기록 (입력 규칙과 같음)
drop policy if exists logs_update on public.workout_logs;
create policy logs_update on public.workout_logs for update
  using ((user_id = auth.uid() and is_pt = false)
      or (public.is_my_member(user_id) and (is_pt = true or imported = true)))
  with check ((user_id = auth.uid() and is_pt = false)
      or (public.is_my_member(user_id) and (is_pt = true or imported = true)));

-- 누구의 기록인지, PT/가져온 기록 여부는 수정으로 바꿀 수 없다
create or replace function public.guard_log_update() returns trigger
language plpgsql as $$
begin
  new.user_id := old.user_id; new.is_pt := old.is_pt; new.imported := old.imported; new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists workout_logs_guard on public.workout_logs;
create trigger workout_logs_guard before update on public.workout_logs
  for each row execute function public.guard_log_update();

-- 2) 약관 동의 기록
alter table public.profiles add column if not exists terms_agreed_at timestamptz;
alter table public.profiles add column if not exists under14 boolean not null default false;
alter table public.profiles add column if not exists guardian_agreed boolean not null default false;

-- 이메일 가입은 가입 폼에서 동의한 내용(메타데이터)을 바로 기록한다
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, email, name, role, level, onboarded, terms_agreed_at, under14, guardian_agreed)
  values (
    new.id, lower(new.email),
    coalesce(nullif(m->>'name', ''), nullif(m->>'full_name', ''), nullif(m->>'nickname', ''),
             nullif(m->>'preferred_username', ''), nullif(m->>'user_name', ''), ''),
    case when m->>'role' = 'trainer' then 'trainer' else 'member' end,
    case when m->>'level' in ('초급','중급','고급') then m->>'level' else '초급' end,
    coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email',
    case when m->>'terms_agreed' = 'true' then now() end,
    coalesce(m->>'under14', '') = 'true',
    coalesce(m->>'guardian_agreed', '') = 'true'
  ) on conflict (id) do nothing;
  return new;
end $$;

-- 소셜 가입·기존 회원은 앱에서 동의하면 서버 시각으로 기록
create or replace function public.agree_terms(p_under14 boolean, p_guardian boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  if coalesce(p_under14, false) and not coalesce(p_guardian, false) then
    raise exception '만 14세 미만은 보호자(법정대리인) 동의가 필요해요';
  end if;
  update profiles set terms_agreed_at = now(), under14 = coalesce(p_under14, false),
         guardian_agreed = coalesce(p_guardian, false)
  where id = auth.uid();
end $$;
revoke execute on function public.agree_terms(boolean, boolean) from public, anon;
grant execute on function public.agree_terms(boolean, boolean) to authenticated;

-- 3) 회원 탈퇴: 내 프로필과 모든 기록(운동·인바디·PT·노트)을 지우고 로그인 계정도 삭제한다.
--    트레이너가 직접 등록한 '앱 미사용 회원'은 그 트레이너만 볼 수 있으므로 함께 지운다.
--    다른 회원의 담당 트레이너였다면 그 회원들은 '강사 미연결' 상태가 된다(trainer_id → null).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception '로그인이 필요해요'; end if;
  delete from public.profiles where is_managed and trainer_id = me;
  delete from public.profiles where id = me;
  delete from auth.users where id = me;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ======================================================================
-- migration_008_level_names.sql
-- ======================================================================
-- 008: 운동 등급 이름 변경 (스타터 · 루티너 · 빌더 · 마스터 · 믓쟁이)
-- 등급은 앱이 운동 기록으로 자동 계산해 profiles.level 에 저장한다. 이전 값(초급/중급/고급, 중간에 쓰던 이름)도 계속 허용한다.
-- migration_007 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

alter table public.profiles drop constraint if exists profiles_level_check;
alter table public.profiles add constraint profiles_level_check
  check (level in ('초급','중급','고급','헬린이','헬스러','헬창','고인물','선수','구경꾼','쇠맛','쇠질러','쇠박이',
                   '스타터','루티너','빌더','마스터','믓쟁이'));

-- 중간에 쓰인 이름을 새 이름으로 옮긴다. 초급/중급/고급은 앱이 로그인할 때 기록으로 다시 계산한다.
update public.profiles set level = case level
  when '헬린이' then '스타터' when '구경꾼' then '스타터'
  when '헬스러' then '루티너' when '쇠맛' then '루티너'
  when '헬창' then '빌더' when '쇠질러' then '빌더'
  when '고인물' then '마스터' when '쇠박이' then '마스터'
  when '선수' then '믓쟁이' end
where level in ('헬린이','헬스러','헬창','고인물','선수','구경꾼','쇠맛','쇠질러','쇠박이');

-- ======================================================================
-- migration_009_account_cleanup.sql
-- ======================================================================
-- 009: 계정 삭제 시 프로필·수업 일정 정리
-- migration_005 에서 profiles.id → auth.users 외래키를 풀었기 때문에, Supabase 대시보드에서 사용자(auth.users)를
-- 지우면 profiles 와 그에 딸린 PT 일정·기록이 남는다. auth.users 행이 지워질 때 프로필도 함께 지운다.
--  · 트레이너가 지워지면: 그 트레이너의 PT 일정, 직접 등록한 앱 미사용 회원, 회원 메모가 함께 지워지고
--    담당 회원은 '강사 미연결'(trainer_id null)이 된다.
--  · 회원이 지워지면: 그 회원의 기록·인바디·PT 일정이 함께 지워진다.
-- migration_008 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)

create or replace function public.handle_user_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.pt_schedules where trainer_id = old.id or member_id = old.id;
  delete from public.profiles where is_managed and trainer_id = old.id;
  delete from public.profiles where id = old.id;
  return old;
end $$;

drop trigger if exists on_auth_user_deleted on auth.users;
create trigger on_auth_user_deleted after delete on auth.users
  for each row execute function public.handle_user_deleted();

-- 앱의 '회원 탈퇴'도 PT 일정을 명시적으로 지운다 (외래키 cascade 에 더해)
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception '로그인이 필요해요'; end if;
  delete from public.pt_schedules where trainer_id = me or member_id = me
     or member_id in (select id from public.profiles where is_managed and trainer_id = me);
  delete from public.profiles where is_managed and trainer_id = me;
  delete from public.profiles where id = me;
  delete from auth.users where id = me;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ======================================================================
-- migration_010_trainer_log_notes.sql
-- ======================================================================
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

-- === migration_011_pt_status.sql ===
-- 011: PT 상태 정리 — 예정 / 진행중 / 완료 (시간으로 앱이 자동 계산)
-- 회원의 PT 신청 기능은 없어졌다(트레이너만 일정 등록·수정·삭제). 여러 번 실행해도 안전.
-- 회원 PT 신청/취소 정책 제거 + 남은 신청·취소 행 정리
drop policy if exists pt_member_request on public.pt_schedules;
drop policy if exists pt_member_cancel on public.pt_schedules;
delete from public.pt_schedules where status = 'canceled';
update public.pt_schedules set status = 'scheduled' where status = 'requested';

-- === migration_012_former_members.sql ===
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

-- === migration_013_program_start.sql ===
-- 013: 파워빌딩 4분할 시작일(1일차). 앱이 없으면 이 기기에만 저장하므로 실행하지 않아도 동작하지만,
-- 실행하면 기기를 바꿔도 같은 주기를 이어서 쓴다. migration_012 실행 후, Supabase SQL Editor에서 실행하세요. (여러 번 실행해도 안전)
alter table public.profiles add column if not exists program_start date;

-- === migration_014_sheet_sync.sql ===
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

-- === migration_015_exercise_guide.sql ===
-- 운동 가이드: exercises 에 기구·주동근·보조근·설명 컬럼을 추가하고 기존 운동에 값을 채운다. (여러 번 실행해도 안전)
-- 생성: python3 scripts/gen_exercise_guide.py   (직접 고친 값은 cue 가 이미 있으면 덮어쓰지 않는다)
-- 근육 id: chest front_delt side_delt rear_delt biceps triceps forearm abs obliques serratus traps lats mid_back lower_back glutes quads hamstrings adductors calves

alter table public.exercises add column if not exists equipment text;
alter table public.exercises add column if not exists primary_muscles text[] not null default '{}';
alter table public.exercises add column if not exists secondary_muscles text[] not null default '{}';
alter table public.exercises add column if not exists cue text;

update public.exercises e
   set equipment = v.eq,
       primary_muscles = case when v.pm = '' then '{}'::text[] else string_to_array(v.pm, ',') end,
       secondary_muscles = case when v.sm = '' then '{}'::text[] else string_to_array(v.sm, ',') end,
       cue = v.cue
  from (values
  ('전신', '케틀벨 클린&프레스', '케틀벨', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', '백 스쿼트', '바벨', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '풀업', '맨몸', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('가슴', '푸쉬업', '맨몸', 'chest', 'triceps,front_delt,abs', '몸을 일직선으로 유지하고 가슴이 바닥에 닿을 만큼 내렸다가 밀어요'),
  ('어깨', '오버헤드프레스', '바벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '케이블 컬', '케이블', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요'),
  ('삼두', '케이블 푸쉬다운', '케이블', 'triceps', 'forearm', '팔꿈치를 옆구리에 고정하고 아래로 끝까지 펴서 꽉 조여요'),
  ('복근_신전근', '크리스 크로스', '맨몸', 'obliques,abs', '', '팔꿈치가 아니라 갈비뼈를 반대쪽 골반으로 가져오듯 몸통을 비틀어요'),
  ('필라테스', '체어 스완', '체어', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('애니멀플로우', 'Beast Lift', '맨몸', 'abs,front_delt', 'quads,glutes', '네발 자세에서 무릎을 살짝 띄운 채 한 손과 반대 발씩 들어 균형을 잡아요'),
  ('BASIC', '호흡체크', '맨몸', 'abs', '', '갈비뼈가 옆·뒤로 벌어지도록 코로 마시고 입으로 길게 내쉬어요'),
  ('전신', '케틀벨 런지&프레스', '케틀벨', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '백 스쿼트(스미스)', '스미스', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '풀업(밴드)', '밴드', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('가슴', '벤치프레스(플랫)', '바벨', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('어깨', '오버헤드프레스(덤벨)', '덤벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '케이블 리버스 컬', '케이블', 'forearm,biceps', '', '손등이 위로 가게 잡고 손목을 꺾지 않고 올려요'),
  ('삼두', '케이블 킥백', '케이블', 'triceps', 'rear_delt', '상체를 숙이고 윗팔을 몸통에 고정한 채 팔꿈치만 뒤로 펴요'),
  ('복근_신전근', '원레그스트레치', '맨몸', 'abs', 'quads', '허리가 바닥에서 뜨지 않게 하복부를 눌러 다리와 호흡을 맞춰요'),
  ('필라테스', '친인', '매트', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('애니멀플로우', 'Beast Travelling', '맨몸', 'abs,front_delt', 'quads,glutes,triceps', '무릎을 띄운 채 손과 발을 교차하며 앞뒤·옆으로 이동해요'),
  ('BASIC', '테이블탑', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '케틀벨 클린&스쿼트', '케틀벨', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', '프론트 스쿼트', '바벨', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '풀업(어시스트)', '머신', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('가슴', '벤치프레스(인클라인)', '바벨', 'chest,front_delt', 'triceps', '벤치를 30~45도로 세우고 가슴 윗부분으로 밀어 올려요'),
  ('어깨', '숄더프레스(덤벨)', '덤벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '덤벨 컬', '덤벨', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요'),
  ('삼두', '오버헤드 트라이셉스 익스텐션(케이블)', '케이블', 'triceps', 'forearm', '팔꿈치를 모은 채 머리 뒤로 내렸다가 위로 완전히 펴요'),
  ('복근_신전근', '시저', '맨몸', 'abs', 'quads', '허리가 바닥에서 뜨지 않게 하복부를 눌러 다리와 호흡을 맞춰요'),
  ('필라테스', '넥컬', '매트', 'abs', 'traps', '턱을 가슴 쪽으로 살짝 당기며 목 앞쪽 힘으로 머리를 들어요'),
  ('애니멀플로우', 'Loaded Beast', '맨몸', 'abs,front_delt', 'quads,glutes,triceps', '무릎을 띄운 자세에서 체중을 손으로 옮기며 몸통을 낮게 고정해요'),
  ('BASIC', '데드버그', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '바벨 클린&프레스', '바벨', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', '프론트 스쿼트(케틀벨)', '케틀벨', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '오버그립 바벨로우', '바벨', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '덤벨 벤치프레스(인클라인)', '덤벨', 'chest,front_delt', 'triceps', '벤치를 30~45도로 세우고 가슴 윗부분으로 밀어 올려요'),
  ('어깨', '숄더프레스(머신)', '머신', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '케이블 헤머 컬', '케이블', 'biceps,forearm', '', '손바닥이 마주 보게 쥐고 팔꿈치를 옆구리에 붙인 채 올려요'),
  ('삼두', '오버헤드 트라이셉스 익스텐션(덤벨)', '덤벨', 'triceps', 'forearm', '팔꿈치를 모은 채 머리 뒤로 내렸다가 위로 완전히 펴요'),
  ('복근_신전근', '크런치', '맨몸', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('필라테스', '컬업', '매트', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('애니멀플로우', 'Beast Reach', '맨몸', 'abs,front_delt', 'obliques,glutes', '무릎을 띄운 채 한 팔을 멀리 뻗어, 골반이 돌아가지 않게 버텨요'),
  ('BASIC', '버드독', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '랜드마인 스쿼트&프레스', '랜드마인', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '프론트 스쿼트(샌드백)', '샌드백', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '언더그립 바벨로우', '바벨', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '덤벨 벤치프레스(플랫)', '덤벨', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('어깨', '숄더프레스(케이블)', '케이블', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '덤벨 헤머 컬', '덤벨', 'biceps,forearm', '', '손바닥이 마주 보게 쥐고 팔꿈치를 옆구리에 붙인 채 올려요'),
  ('삼두', '덤벨 킥백', '덤벨', 'triceps', 'rear_delt', '상체를 숙이고 윗팔을 몸통에 고정한 채 팔꿈치만 뒤로 펴요'),
  ('복근_신전근', '플랭크', '맨몸', 'abs', 'obliques,front_delt,glutes', '귀–어깨–엉덩이–발목이 일직선이 되게 배에 힘을 주고 버텨요'),
  ('필라테스', '헌드레드', '매트', 'abs', 'quads', '허리가 바닥에서 뜨지 않게 하복부를 눌러 다리와 호흡을 맞춰요'),
  ('애니멀플로우', 'Beast Unload Wave 🌊', '맨몸', 'abs,glutes', 'front_delt,quads', '엉덩이를 뒤로 접어 체중을 덜어내고, 파도치듯 몸통을 앞으로 되돌려요'),
  ('BASIC', '하프레그레이즈', '맨몸', 'abs', 'quads,forearm', '허리가 뜨지 않게 하복부 힘으로 다리를 들어 올리고 천천히 내려요'),
  ('전신', '렌드마인 런지&프레스', '랜드마인', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '풀 스쿼트', '바벨', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('등', '원암 덤벨로우', '덤벨', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '머신 벤치프레스(인클라인)', '머신', 'chest,front_delt', 'triceps', '벤치를 30~45도로 세우고 가슴 윗부분으로 밀어 올려요'),
  ('어깨', '시티드 숄더프레스(덤벨)', '덤벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '인클라인 덤벨 컬', '덤벨', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요'),
  ('삼두', '라잉 오버헤드 트라이셉스 익스텐션', '맨몸', 'triceps', 'forearm', '팔꿈치를 모은 채 머리 뒤로 내렸다가 위로 완전히 펴요'),
  ('복근_신전근', '사이드 플랭크', '맨몸', 'obliques', 'abs,adductors,side_delt', '발부터 머리까지 일직선으로, 골반이 처지지 않게 옆으로 버텨요'),
  ('필라테스', '힌지백', '매트', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('애니멀플로우', 'Beast Unload', '맨몸', 'abs,glutes', 'front_delt,quads', '엉덩이를 뒤로 접어 체중을 덜어내고, 파도치듯 몸통을 앞으로 되돌려요'),
  ('BASIC', '덩키킥', '맨몸', 'glutes', 'hamstrings,abs', '네발 자세에서 무릎을 굽힌 채 발바닥이 천장을 향하게 엉덩이로 차올려요'),
  ('전신', '샌드백 클린&스쿼트', '샌드백', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', 'V 스쿼트', '맨몸', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('등', '덤벨로우', '덤벨', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '머신 벤치프레스(플랫)', '머신', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('어깨', '시티드 숄더프레스(바벨)', '바벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '바벨컬', '바벨', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요'),
  ('삼두', '벤치 딥스', '맨몸', 'chest,triceps', 'front_delt', '몸을 앞으로 살짝 기울여 어깨가 으쓱하지 않게 내려갔다 올라와요'),
  ('복근_신전근', '슈퍼맨', '맨몸', 'lower_back', 'glutes,rear_delt', '턱을 살짝 당기고 팔다리를 동시에 들어 허리가 아닌 엉덩이·등 전체로 버텨요'),
  ('필라테스', '리포머 - 스쿼트', '리포머', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('애니멀플로우', 'Beast Scorpion🦂 reach', '맨몸', 'abs,obliques', 'front_delt,glutes', '한 다리를 반대쪽으로 넘기며 몸통을 비틀고 시선은 손을 따라가요'),
  ('BASIC', '버드독(오버헤드)', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '덤벨 스쿼트&프레스', '덤벨', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '불가리안 스플릿 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('등', '암풀다운', '케이블', 'lats', 'triceps,abs', '팔을 거의 편 채로 팔꿈치가 아닌 등 힘으로 허벅지까지 끌어내려요'),
  ('가슴', '스미스 벤치프레스(인클라인)', '스미스', 'chest,front_delt', 'triceps', '벤치를 30~45도로 세우고 가슴 윗부분으로 밀어 올려요'),
  ('어깨', '시티드 숄더프레스(스미스)', '스미스', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('이두', '리버스컬', '바벨', 'forearm,biceps', '', '손등이 위로 가게 잡고 손목을 꺾지 않고 올려요'),
  ('복근_신전근', '4point 로테이션', '맨몸', 'obliques', 'abs,mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요'),
  ('필라테스', '리포머 - 원암오버헤드프레스', '리포머', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('애니멀플로우', 'Crocodile🐊 Crawl', '맨몸', 'abs,front_delt', 'chest,triceps,quads', '몸을 낮게 붙이고 팔꿈치와 무릎을 교차해 악어처럼 기어가요'),
  ('BASIC', '4point 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '스쿼트&프레스', '맨몸', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '점프 불가리안 스플릿 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('등', '티바로우(랜드마인)', '랜드마인', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '스미스 벤치프레스(플랫)', '스미스', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('어깨', '원암 케틀벨 숄더프레스', '케틀벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('복근_신전근', 'AB슬라이드', '맨몸', 'abs', 'lats,front_delt,obliques', '골반이 꺾이지 않게 배를 말아 유지하며 천천히 뻗었다가 돌아와요'),
  ('필라테스', '리포머 - 스플릿 스쿼트', '리포머', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('애니멀플로우', 'Crab reach', '맨몸', 'glutes,triceps', 'abs,rear_delt', '엉덩이를 띄운 채 한 팔을 머리 위로 뻗어 가슴을 활짝 열어요'),
  ('BASIC', '스텐딩 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '윈드밀', '맨몸', 'obliques', 'hamstrings,glutes,side_delt', '엉덩이를 뒤로 빼며 옆으로 숙이고, 위로 든 팔은 계속 바라봐요'),
  ('하체', '점프 스쿼트', '맨몸', 'quads,glutes,calves', 'hamstrings,abs', '앉았다가 폭발적으로 뛰고, 착지는 무릎을 굽혀 부드럽게 받아요'),
  ('등', '티바로우(머신)', '머신', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '딥스', '맨몸', 'chest,triceps', 'front_delt', '몸을 앞으로 살짝 기울여 어깨가 으쓱하지 않게 내려갔다 올라와요'),
  ('어깨', '원암 리버스 케틀벨 숄더프레스', '케틀벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('복근_신전근', '트위스트 크런치', '맨몸', 'obliques,abs', '', '팔꿈치가 아니라 갈비뼈를 반대쪽 골반으로 가져오듯 몸통을 비틀어요'),
  ('필라테스', '리포머 - 원암 체스트 프레스', '리포머', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('BASIC', '닐링 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '점핑잭', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '피스톨 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,abs,calves', '한 발로 균형을 잡고 천천히 앉고, 반동 없이 일어나요'),
  ('등', '시티드 로우(언더그립)', '케이블', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '딥스(어시스트)', '머신', 'chest,triceps', 'front_delt', '몸을 앞으로 살짝 기울여 어깨가 으쓱하지 않게 내려갔다 올라와요'),
  ('어깨', '비하인드 넥 프레스', '바벨', 'side_delt,front_delt', 'triceps,traps', '목 뒤에서 가볍게 시작하고, 어깨가 불편하면 앞쪽 프레스로 바꿔요'),
  ('복근_신전근', '행잉 레그레이즈', '맨몸', 'abs', 'quads,forearm', '허리가 뜨지 않게 하복부 힘으로 다리를 들어 올리고 천천히 내려요'),
  ('필라테스', '포트데브라', '매트', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('BASIC', '벤치 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '버피테스트', '맨몸', 'quads,chest', 'triceps,abs,front_delt,glutes', '엎드렸다가 몸을 튕겨 일어나 점프까지 리듬을 끊지 않고 이어가요'),
  ('하체', '맨몸 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('등', '시티드 로우(오버그립)', '케이블', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '펙덱플라이', '머신', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '비하인드 넥 프레스(머신)', '머신', 'side_delt,front_delt', 'triceps,traps', '목 뒤에서 가볍게 시작하고, 어깨가 불편하면 앞쪽 프레스로 바꿔요'),
  ('복근_신전근', '리버스 크런치', '맨몸', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('필라테스', '바렐 - 풀 스완', '바렐', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('BASIC', '시티드 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '하이니', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '스플릿 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('등', '시티드 로우(뉴트럴그립)', '케이블', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '풀 오버', '맨몸', 'chest,lats', 'triceps', '팔꿈치를 살짝 굽힌 채 큰 호를 그리며 머리 뒤로 내렸다 가슴 위로 끌어와요'),
  ('어깨', '비하인드 넥 프레스(스미스)', '스미스', 'side_delt,front_delt', 'triceps,traps', '목 뒤에서 가볍게 시작하고, 어깨가 불편하면 앞쪽 프레스로 바꿔요'),
  ('복근_신전근', '더블레그스트레치', '맨몸', 'abs', 'quads', '허리가 바닥에서 뜨지 않게 하복부를 눌러 다리와 호흡을 맞춰요'),
  ('필라테스', '리포머 - 투 풋바 힙힌지', '리포머', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '하프닐링 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '사이드 점프', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '스플릿 스쿼트(스미스)', '스미스', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('등', '원암 시티드 로우', '케이블', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('가슴', '케이블플라이', '케이블', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '리버스펙덱플라이', '머신', 'rear_delt', 'mid_back,traps', '가슴을 패드에 붙이고 팔을 뒤로 벌려 날개뼈를 모아요'),
  ('복근_신전근', '레그레이즈', '맨몸', 'abs', 'quads,forearm', '허리가 뜨지 않게 하복부 힘으로 다리를 들어 올리고 천천히 내려요'),
  ('필라테스', '리포머 - 투 스트랩 힙힌지', '리포머', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '프레첼스트레칭', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '사이드 스텝', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '스플릿 스쿼트(덤벨)', '덤벨', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요'),
  ('등', '랫풀다운(오버그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '케이블플라이(하이)', '케이블', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '케이블 플라이', '케이블', 'rear_delt,side_delt', 'mid_back,traps', '케이블 높이를 어깨에 맞추고 팔을 옆·뒤로 벌려요'),
  ('복근_신전근', '팔로프 프레스', '맨몸', 'abs', 'lats,front_delt,obliques', '골반이 꺾이지 않게 배를 말아 유지하며 천천히 뻗었다가 돌아와요'),
  ('필라테스', '체어 - 힙힌지&페달프레스', '체어', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '프로그 스퀴즈', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '암워킹', '맨몸', 'front_delt,abs', 'chest,triceps,hamstrings', '손으로 걸어 나가 플랭크 자세를 만들고, 허리가 꺾이지 않게 버텨요'),
  ('하체', '와이드스쿼트', '맨몸', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('등', '랫풀다운(언더그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '케이블플라이(로우)', '케이블', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '페이스풀', '케이블', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('복근_신전근', '토터치 크런치', '맨몸', 'obliques,abs', '', '팔꿈치가 아니라 갈비뼈를 반대쪽 골반으로 가져오듯 몸통을 비틀어요'),
  ('필라테스', '캐딜락 - 스텐딩 힙힌지', '캐딜락', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '스카풀라 무브먼트(굴곡)', '맨몸', 'serratus', 'front_delt,chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요'),
  ('전신', '서전트', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '와이드스쿼트(케틀벨)', '케틀벨', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('등', '랫풀다운(클로즈그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '체스트 프레스(오버그립)', '머신', 'chest', 'front_delt,triceps', '등받이에 날개뼈를 붙이고 손잡이를 가슴 높이에서 앞으로 밀어요'),
  ('어깨', '사레레(덤벨)', '덤벨', 'side_delt', 'traps', '팔꿈치를 살짝 굽히고 어깨 높이까지만 옆으로 들어 올려요'),
  ('복근_신전근', '스태빌리티 볼 롤 아웃', '짐볼', 'abs', 'lats,front_delt,obliques', '골반이 꺾이지 않게 배를 말아 유지하며 천천히 뻗었다가 돌아와요'),
  ('필라테스', '캐딜락 - 풀업', '캐딜락', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('BASIC', '스카풀라 무브먼트(외전)', '맨몸', 'serratus', 'front_delt,chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요'),
  ('전신', '제자리 점프', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '원레그 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,abs,calves', '한 발로 균형을 잡고 천천히 앉고, 반동 없이 일어나요'),
  ('등', '랫풀다운(뉴트럴그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '체스트 프레스(뉴트럴그립)', '머신', 'chest', 'front_delt,triceps', '등받이에 날개뼈를 붙이고 손잡이를 가슴 높이에서 앞으로 밀어요'),
  ('어깨', '사레레(케이블)', '케이블', 'side_delt', 'traps', '팔꿈치를 살짝 굽히고 어깨 높이까지만 옆으로 들어 올려요'),
  ('복근_신전근', '스태빌리티 볼 익스체인지', '짐볼', 'abs', 'quads', '상체와 다리를 동시에 들어 V자를 만들고, 반동 없이 천천히 내려와요'),
  ('필라테스', '체어 - 포워드 런지', '체어', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('BASIC', '전거근 운동(비고)', '맨몸', 'serratus', 'front_delt,chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요'),
  ('전신', '스텝업', '맨몸', 'quads,glutes', 'hamstrings,calves', '앞발에 체중을 싣고 천천히 내려갔다가 발바닥 전체로 밀고 올라와요'),
  ('하체', '사이드런지', '맨몸', 'quads,glutes,adductors', 'hamstrings', '한쪽으로 엉덩이를 뒤로 빼며 앉고, 반대 다리는 곧게 펴요'),
  ('등', '랫풀다운(맥그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '웨이브 푸시업', '맨몸', 'chest', 'triceps,front_delt,abs', '몸을 일직선으로 유지하고 가슴이 바닥에 닿을 만큼 내렸다가 밀어요'),
  ('어깨', '사이드라잉 사레레', '맨몸', 'side_delt', 'traps', '팔꿈치를 살짝 굽히고 어깨 높이까지만 옆으로 들어 올려요'),
  ('복근_신전근', '코펜하겐 플랭크', '맨몸', 'obliques', 'abs,adductors,side_delt', '발부터 머리까지 일직선으로, 골반이 처지지 않게 옆으로 버텨요'),
  ('필라테스', '바렐 - 라운드백', '바렐', 'abs', 'lower_back,quads', '척추를 한 마디씩 말듯이 내려가며 배를 길게 눌러 컨트롤해요'),
  ('BASIC', '크램쉘', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('전신', '플랭크', '맨몸', 'abs', 'obliques,front_delt,glutes', '귀–어깨–엉덩이–발목이 일직선이 되게 배에 힘을 주고 버텨요'),
  ('하체', '사이드런지(케틀벨)', '케틀벨', 'quads,glutes,adductors', 'hamstrings', '한쪽으로 엉덩이를 뒤로 빼며 앉고, 반대 다리는 곧게 펴요'),
  ('등', '랫풀다운(와이드 맥그립)', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('가슴', '덤벨 플라이(플랫)', '덤벨', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '벤레레', '덤벨', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('복근_신전근', 'v-up', '맨몸', 'abs', 'quads', '상체와 다리를 동시에 들어 V자를 만들고, 반동 없이 천천히 내려와요'),
  ('필라테스', '바렐 - 라운드백(PRE)', '바렐', 'abs', 'lower_back,quads', '척추를 한 마디씩 말듯이 내려가며 배를 길게 눌러 컨트롤해요'),
  ('BASIC', '리버스 크램쉘', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('전신', '플랭크 케틀벨 로우', '케틀벨', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '스쿼트&런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('등', '풀오버', '맨몸', 'lats', 'chest,triceps', '팔꿈치를 살짝 굽힌 채 큰 호를 그리며 머리 뒤로 내렸다 가슴 위로 끌어와요'),
  ('가슴', '덤벨 플라이(인클라인)', '덤벨', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('어깨', '케이블 리버스 플라이(투암)', '케이블', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('복근_신전근', '스타피쉬 사이드 플랭크', '맨몸', 'obliques', 'abs,adductors,side_delt', '발부터 머리까지 일직선으로, 골반이 처지지 않게 옆으로 버텨요'),
  ('필라테스', '바렐 - 프론 스완', '바렐', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('BASIC', '밴디드 백 펄스', '밴드', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('전신', '플랭크 패쓰쓰루', '맨몸', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '리버스 런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('등', '루마니안 데드리프트', '바벨', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('가슴', '체스트 프레스(케이블)', '케이블', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('어깨', '케이블 리버스 플라이(원암)', '케이블', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('필라테스', '캐딜락 - 핸드스트랩 하프닐링 프레스', '캐딜락', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('BASIC', '밴디드 프론트 펄스', '밴드', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('전신', '플랭크 숄더탭', '맨몸', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '컬시 런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('등', '하이로우(머신)', '머신', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', '스키점프', '맨몸', 'side_delt', 'front_delt', '어깨 힘을 빼고 팔을 부드럽게 흔들어 관절을 풀어줘요'),
  ('필라테스', '바렐 - 오블리크 플렉션', '바렐', 'obliques,abs', '', '팔꿈치가 아니라 갈비뼈를 반대쪽 골반으로 가져오듯 몸통을 비틀어요'),
  ('BASIC', 'Y밸런스', '맨몸', 'traps', 'rear_delt,mid_back', '엄지를 위로 하고 팔을 Y자로 들어 올려, 승모근 아랫부분으로 날개뼈를 끌어내려요'),
  ('전신', '플랭크 푸시업', '맨몸', 'abs,chest,triceps', 'front_delt,glutes', '플랭크에서 팔꿈치를 펴고 몸이 일직선인 채로 밀어 올려요'),
  ('하체', '3D 런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('등', '로터리 렛풀다운', '케이블', 'lats', 'biceps,mid_back,rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'),
  ('어깨', '프론트 레이즈(덤벨)', '덤벨', 'front_delt', 'chest,traps', '어깨 높이까지만 반동 없이 들어 올리고 천천히 내려요'),
  ('필라테스', '롤바 - 리버스 노르딕 컬', '롤바', 'hamstrings', 'glutes,calves', '무릎 아래를 고정하고 몸을 일직선으로 유지하며 천천히 앞으로 내려가요'),
  ('BASIC', 'T레이즈', '맨몸', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('전신', '마운틴클라이밍', '맨몸', 'abs,quads', 'front_delt,obliques', '어깨 아래에 손을 두고 무릎을 가슴 쪽으로 번갈아 빠르게 당겨요'),
  ('하체', '워킹런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('등', '롱풀(머신)', '머신', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', '프론트 레이즈(케이블)', '케이블', 'front_delt', 'chest,traps', '어깨 높이까지만 반동 없이 들어 올리고 천천히 내려요'),
  ('필라테스', '리포머 - 투 스트렙 하프닐링 로테이션', '리포머', 'obliques', 'abs,mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요'),
  ('BASIC', 'Y레이즈', '맨몸', 'traps', 'rear_delt,mid_back', '엄지를 위로 하고 팔을 Y자로 들어 올려, 승모근 아랫부분으로 날개뼈를 끌어내려요'),
  ('전신', '케틀벨 클린', '케틀벨', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', '컨벤셔널 데드리프트', '바벨', 'glutes,hamstrings,lower_back', 'quads,traps,forearm,lats', '바를 몸에 붙인 채 바닥을 밀어내듯 일어서며, 끝에서 엉덩이를 완전히 펴요'),
  ('등', '암풀다운(로프)', '케이블', 'lats', 'triceps,abs', '팔을 거의 편 채로 팔꿈치가 아닌 등 힘으로 허벅지까지 끌어내려요'),
  ('어깨', '플랭크 돌핀', '맨몸', 'front_delt,abs', 'triceps,serratus', '팔꿈치로 버틴 채 엉덩이를 높이 들어 어깨가 몸쪽으로 눌리게 해요'),
  ('필라테스', '리포머 - 투 풋바 하프닐링 로테이션', '리포머', 'obliques', 'abs,mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요'),
  ('BASIC', 'W레이즈', '맨몸', 'rear_delt', 'mid_back,traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요'),
  ('전신', '샌드백 클린', '샌드백', 'glutes,quads,front_delt', 'hamstrings,traps,triceps,abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요'),
  ('하체', '루마니안 데드리프트', '바벨', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('등', '인버티드 로우', '맨몸', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', '시티드 OARK S.P', '맨몸', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('필라테스', '트라페즈 - 힙브릿지', '트라페즈', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('BASIC', '코브라', '맨몸', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('전신', '원레그 하이니', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '원레그 데드리프트', '바벨', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('등', '케틀벨 로우', '케틀벨', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', 'K.B HALO', '케틀벨', 'front_delt,side_delt', 'traps,triceps,abs', '케틀벨을 머리 둘레로 돌리며 몸통은 고정해요'),
  ('필라테스', '트라페즈 - 원레그 힙브릿지', '트라페즈', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('BASIC', '원레그 스텐딩', '맨몸', 'glutes', 'abs,adductors', '한 발로 서서 골반이 기울지 않게 균형을 잡아요'),
  ('전신', '런지', '맨몸', 'quads,glutes', 'hamstrings,calves', '앞발에 체중을 싣고 천천히 내려갔다가 발바닥 전체로 밀고 올라와요'),
  ('하체', '원레그 데드리프트(스미스)', '스미스', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('등', '케이블 로우', '케이블', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', '아놀드 프레스', '덤벨', 'front_delt,side_delt', 'triceps,traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요'),
  ('필라테스', '트라페즈 - 힙브릿지+컬', '트라페즈', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('BASIC', '하프닐링 월 푸시', '맨몸', 'serratus', 'front_delt,chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요'),
  ('전신', '파머스 캐리', '맨몸', 'forearm,traps', 'abs,obliques,glutes', '어깨를 내리고 가슴을 펴서, 무거운 것을 들고 바른 자세로 걸어요'),
  ('하체', '케틀벨 루마니안 데드리프트', '케틀벨', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('등', '밴디드 로우', '밴드', 'lats,mid_back', 'rear_delt,biceps,lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요'),
  ('어깨', '오버헤드슈러그', '맨몸', 'traps', 'side_delt,forearm', '어깨를 귀 쪽으로 으쓱 올리고 꼭대기에서 잠깐 멈춰요'),
  ('필라테스', '롤바 - 원암 원레그 데드리프트', '롤바', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('BASIC', '4point 펠빅로테이션', '맨몸', 'abs,obliques', 'glutes', '네발 자세에서 골반만 작게 굴려 허리 움직임을 익혀요'),
  ('전신', '스텝박스 - 점프 스쿼트', '스텝박스', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '샌드백 루마니안 데드리프트', '샌드백', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('등', '페이크 풀업', '맨몸', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('어깨', '덤벨 슈러그', '덤벨', 'traps', 'side_delt,forearm', '어깨를 귀 쪽으로 으쓱 올리고 꼭대기에서 잠깐 멈춰요'),
  ('필라테스', '롤바 - 체스트 프레스', '롤바', 'chest', 'front_delt,triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'),
  ('BASIC', '펠빅 무브먼트', '맨몸', 'abs,obliques', 'glutes', '네발 자세에서 골반만 작게 굴려 허리 움직임을 익혀요'),
  ('전신', '스텝박스 - 로테이션 점프 스쿼트', '스텝박스', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '케틀벨 컨벤셔널 데드리프트', '케틀벨', 'glutes,hamstrings,lower_back', 'quads,traps,forearm,lats', '바를 몸에 붙인 채 바닥을 밀어내듯 일어서며, 끝에서 엉덩이를 완전히 펴요'),
  ('등', '매달리기', '맨몸', 'forearm,lats', 'abs,traps', '어깨를 으쓱하지 않고 바에 매달려 악력과 어깨 안정성을 길러요'),
  ('어깨', '바벨 슈러그', '바벨', 'traps', 'side_delt,forearm', '어깨를 귀 쪽으로 으쓱 올리고 꼭대기에서 잠깐 멈춰요'),
  ('필라테스', '바렐 - 스트레치 시리즈', '바렐', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('BASIC', '4point 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('전신', '스텝박스 - 다운 점프 스쿼트', '스텝박스', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '샌드백 컨벤셔널 데드리프트', '샌드백', 'glutes,hamstrings,lower_back', 'quads,traps,forearm,lats', '바를 몸에 붙인 채 바닥을 밀어내듯 일어서며, 끝에서 엉덩이를 완전히 펴요'),
  ('어깨', '업라이트 로우', '바벨', 'side_delt,traps', 'front_delt,biceps', '바를 몸에 붙여 팔꿈치가 손보다 높게 가슴 높이까지만 끌어올려요'),
  ('필라테스', '바렐 - 벤트니', '바렐', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('BASIC', '푸쉬업플러스', '맨몸', 'serratus', 'front_delt,chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요'),
  ('전신', '플랭크 니킥', '맨몸', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '스티프데드리프트(덤벨)', '덤벨', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('어깨', '스캡션', '맨몸', 'front_delt,side_delt', 'traps', '엄지를 위로 한 채 몸 앞쪽 대각선(Y자)으로 어깨 높이까지 들어요'),
  ('필라테스', '롤바 - 롤업&롤다운', '롤바', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('BASIC', '사이드라잉 힙 모빌리티', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '플랭크 트위스트', '맨몸', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '스티프데드리프트(스미스)', '스미스', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('어깨', '팬듈럼', '맨몸', 'side_delt', 'front_delt', '어깨 힘을 빼고 팔을 부드럽게 흔들어 관절을 풀어줘요'),
  ('필라테스', '리포머 - 체스트 플라이', '리포머', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요'),
  ('BASIC', '유산소', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '대화할 수 있을 정도의 숨찬 강도를 20분 이상 이어가요'),
  ('전신', '런지&프레스', '맨몸', 'quads,glutes,front_delt', 'triceps,abs,side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요'),
  ('하체', '레그프레스', '머신', 'quads,glutes', 'hamstrings,adductors', '허리를 등받이에 붙이고, 무릎이 완전히 잠기기 직전까지만 밀어요'),
  ('필라테스', '롤바 - 닐링힙힌지', '롤바', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '라잉 레그익스텐션', '머신', 'quads', '', '무릎이 완전히 펴지는 끝에서 1초 멈추고 천천히 내려요'),
  ('전신', '레니게이드 로우', '맨몸', 'lats,abs', 'obliques,mid_back,triceps', '플랭크를 유지한 채 한 쪽씩 당기고, 골반이 돌아가지 않게 해요'),
  ('하체', '레그컬', '머신', 'hamstrings', 'calves,glutes', '엉덩이가 뜨지 않게 고정하고 발꿈치를 엉덩이 쪽으로 당겨요'),
  ('필라테스', '캐딜락 - 스쿼트', '캐딜락', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('BASIC', '라잉 레그컬', '머신', 'hamstrings', 'calves,glutes', '엉덩이가 뜨지 않게 고정하고 발꿈치를 엉덩이 쪽으로 당겨요'),
  ('전신', 'PHA [상하지 교차 시스템]', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '시티드 레그컬', '머신', 'hamstrings', 'calves,glutes', '엉덩이가 뜨지 않게 고정하고 발꿈치를 엉덩이 쪽으로 당겨요'),
  ('필라테스', '리포머 - 카프레이즈', '리포머', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요'),
  ('BASIC', '머메이드 힙힌지', '맨몸', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('전신', '데빌 프레스', '맨몸', 'glutes,front_delt,chest', 'triceps,quads', '바닥에서 덤벨을 끌어올리고 일어서며 머리 위로 한 번에 밀어요'),
  ('하체', '노르딕컬', '맨몸', 'hamstrings', 'glutes,calves', '무릎 아래를 고정하고 몸을 일직선으로 유지하며 천천히 앞으로 내려가요'),
  ('필라테스', '리포머 - 힙브릿지', '리포머', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('BASIC', '포포지션 스트레칭', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '플랭크 버드독', '맨몸', 'abs,obliques', 'front_delt,glutes,lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요'),
  ('하체', '레그익스텐션', '머신', 'quads', '', '무릎이 완전히 펴지는 끝에서 1초 멈추고 천천히 내려요'),
  ('필라테스', '리포머 - 풋 스트랩 버드독', '리포머', 'glutes,hamstrings', 'lower_back,abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요'),
  ('BASIC', '스완 스트레칭', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', 'HIIT[고강도 인터벌 트레이닝]', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '아웃타이', '머신', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('필라테스', '리포머 - 플랭크', '리포머', 'abs,glutes', 'front_delt,obliques', '몸통을 단단히 고정한 채 다리만 정확한 방향으로 움직여요'),
  ('BASIC', '머메이드 사이드 스트레칭', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '스키어', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '이너타이', '머신', 'adductors', 'glutes', '허벅지 안쪽 힘으로 천천히 모았다가 천천히 벌려요'),
  ('필라테스', '리포머 - 사이드플랭크', '리포머', 'obliques', 'abs,adductors,side_delt', '발부터 머리까지 일직선으로, 골반이 처지지 않게 옆으로 버텨요'),
  ('BASIC', '하프닐링 로테이션', '맨몸', 'obliques', 'abs,mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요'),
  ('전신', '점프 런지', '맨몸', 'quads,glutes', 'hamstrings,calves', '뛰어올라 공중에서 다리를 바꾸고 무릎을 굽혀 부드럽게 착지해요'),
  ('하체', '힙쓰러스트', '바벨', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '리포머 - 덩키킥', '리포머', 'abs,glutes', 'front_delt,obliques', '몸통을 단단히 고정한 채 다리만 정확한 방향으로 움직여요'),
  ('BASIC', '케이블 데드리프트', '케이블', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('전신', '슬레드', '슬레드', 'quads,glutes', 'hamstrings,calves', '몸을 앞으로 기울이고 바닥을 밀어내듯 일정한 속도로 밀어요'),
  ('하체', '힙쓰러스트(머신)', '머신', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '리포머 - 스완', '리포머', 'lower_back,mid_back', 'glutes,rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요'),
  ('BASIC', '시티드 내전근 스트레칭', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '로잉', '머신', 'lats,mid_back', 'quads,biceps,hamstrings', '다리 → 상체 → 팔 순서로 힘을 쓰고, 돌아올 때는 반대 순서로 가요'),
  ('하체', '힙쓰러스트(스미스)', '스미스', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '롤업&롤다운', '매트', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('BASIC', '폼롤러[비고]', '폼롤러', 'rear_delt', 'traps', '아픈 부위는 피하고 천천히 롤링하며 긴장을 풀어요'),
  ('전신', '하이풀', '케이블', 'rear_delt,traps', 'mid_back,biceps', '로프를 얼굴 쪽으로 당기며 팔꿈치를 어깨보다 높게 벌려요'),
  ('하체', '원레그 힙쓰러스트', '머신', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '머메이드 스트레치', '매트', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('BASIC', '스트레칭[비고]', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('전신', '스파이더점프', '맨몸', 'quads,calves', 'glutes,hamstrings,abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요'),
  ('하체', '힙프레스', '머신', 'quads,glutes', 'hamstrings,adductors', '허리를 등받이에 붙이고, 무릎이 완전히 잠기기 직전까지만 밀어요'),
  ('필라테스', '체어 - 카프레이즈', '체어', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요'),
  ('BASIC', '회전근개 운동[비고]', '맨몸', 'rear_delt', 'traps', '아픈 부위는 피하고 천천히 롤링하며 긴장을 풀어요'),
  ('전신', '배틀로프', '배틀로프', 'front_delt,abs', 'side_delt,forearm,lats', '무릎을 살짝 굽히고 팔보다는 몸통 전체의 힘으로 파도를 만들어요'),
  ('하체', '케틀벨 스윙', '케틀벨', 'glutes,hamstrings', 'lower_back,abs,forearm', '엉덩이를 뒤로 접었다 힘차게 펴며 휘둘러요. 팔로 들지 않고 힙으로 던져요'),
  ('필라테스', '체어 - 러닝', '체어', 'quads,glutes', 'hamstrings,calves', '기구의 스프링 저항을 천천히 컨트롤하며 무릎과 발끝 방향을 맞춰요'),
  ('BASIC', '힐업', '맨몸', 'quads,glutes', 'hamstrings,calves', '기구의 스프링 저항을 천천히 컨트롤하며 무릎과 발끝 방향을 맞춰요'),
  ('전신', '스내치', '맨몸', 'glutes,hamstrings,traps', 'front_delt,quads,abs', '엉덩이를 힘차게 펴면서 한 번에 머리 위로 올려 팔을 곧게 고정해요'),
  ('하체', '케틀벨 스윙&스쿼트', '케틀벨', 'glutes,hamstrings', 'lower_back,abs,forearm', '엉덩이를 뒤로 접었다 힘차게 펴며 휘둘러요. 팔로 들지 않고 힙으로 던져요'),
  ('필라테스', '체어 - 롤다운&페달프레스', '체어', 'quads,glutes', 'hamstrings,calves', '기구의 스프링 저항을 천천히 컨트롤하며 무릎과 발끝 방향을 맞춰요'),
  ('BASIC', '밴디드 스윙', '밴드', 'glutes,hamstrings', 'lower_back,abs,forearm', '엉덩이를 뒤로 접었다 힘차게 펴며 휘둘러요. 팔로 들지 않고 힙으로 던져요'),
  ('전신', '불가리안 백 스윙', '불가리안백', 'glutes,hamstrings', 'abs,lower_back,forearm', '엉덩이를 뒤로 빼 힘을 모은 뒤 힙을 펴며 백을 어깨 높이까지 휘둘러요'),
  ('하체', '플로어 카프레이즈', '맨몸', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요'),
  ('필라테스', '티저', '매트', 'abs', 'quads', '상체와 다리를 동시에 들어 V자를 만들고, 반동 없이 천천히 내려와요'),
  ('BASIC', '캣카우', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('하체', '스텝박스 카프레이즈', '스텝박스', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요'),
  ('필라테스', '체어 - 벤트니 스트레치', '체어', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('BASIC', '4point 넥무브먼트', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('하체', '원레그 카프레이즈', '맨몸', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요'),
  ('필라테스', '체어 - 사이드 밴드', '체어', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('BASIC', '넥 무브먼트', '맨몸', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('하체', '힙익스텐션', '머신', 'glutes', 'hamstrings,lower_back', '허리를 꺾지 않고 엉덩이 힘으로 다리를 뒤로 뻗어요'),
  ('필라테스', '체어 - 시티드 페달프레스', '체어', 'quads,glutes', 'hamstrings,calves', '기구의 스프링 저항을 천천히 컨트롤하며 무릎과 발끝 방향을 맞춰요'),
  ('하체', '힙브릿지', '맨몸', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '바렐 - 홀스백', '바렐', 'abs', 'lower_back,quads', '척추를 한 마디씩 말듯이 내려가며 배를 길게 눌러 컨트롤해요'),
  ('하체', '프로그 스쿼트', '맨몸', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('필라테스', '체어 - 풀업', '체어', 'lats', 'biceps,mid_back,forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요'),
  ('하체', '원레그 힙브릿지', '맨몸', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('필라테스', '리포머 - 롱토르소', '리포머', 'obliques', 'abs,mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요'),
  ('하체', 'S.S RDL', '맨몸', 'hamstrings,glutes', 'lower_back,forearm,traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요'),
  ('필라테스', '리포머 - 엘리펀트', '리포머', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('하체', 'W-U 풀스퀏 / 발목스트레칭', '맨몸', '', '', '운동 전 몸을 푸는 동작이에요. 반동 없이 호흡에 맞춰 천천히 늘려요'),
  ('필라테스', '리포머 - 크런치', '리포머', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요'),
  ('하체', 'W-U 리자드 포즈 스트레칭', '맨몸', '', '', '운동 전 몸을 푸는 동작이에요. 반동 없이 호흡에 맞춰 천천히 늘려요'),
  ('필라테스', '바렐 - 사이드밴드', '바렐', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요'),
  ('하체', '힙에어플레인', '맨몸', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('하체', '오버헤드스쿼트', '바벨', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('하체', '트랩바 데드리프트', '트랩바', 'glutes,hamstrings,lower_back', 'quads,traps,forearm,lats', '바를 몸에 붙인 채 바닥을 밀어내듯 일어서며, 끝에서 엉덩이를 완전히 펴요'),
  ('하체', '트랩바 스쿼트', '트랩바', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('하체', '핵 스쿼트', '머신', 'quads', 'glutes,hamstrings', '등을 패드에 붙이고 무릎이 발끝 방향으로 가게 깊이 앉아요'),
  ('하체', '짐볼 힙브릿지', '짐볼', 'glutes', 'hamstrings,abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요'),
  ('하체', '짐볼 레그컬', '짐볼', 'hamstrings', 'calves,glutes', '엉덩이가 뜨지 않게 고정하고 발꿈치를 엉덩이 쪽으로 당겨요'),
  ('하체', 'W-U 피죤 스트레칭', '맨몸', '', '', '운동 전 몸을 푸는 동작이에요. 반동 없이 호흡에 맞춰 천천히 늘려요'),
  ('하체', '리버스 하이퍼', '머신', 'glutes', 'hamstrings,lower_back', '허리를 꺾지 않고 엉덩이 힘으로 다리를 뒤로 뻗어요'),
  ('하체', '사이드킥', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('하체', '뎁스 점프', '맨몸', 'quads,glutes,calves', 'hamstrings,abs', '앉았다가 폭발적으로 뛰고, 착지는 무릎을 굽혀 부드럽게 받아요'),
  ('하체', '원레그 케틀벨 스윙', '케틀벨', 'glutes,hamstrings', 'lower_back,abs,forearm', '엉덩이를 뒤로 접었다 힘차게 펴며 휘둘러요. 팔로 들지 않고 힙으로 던져요'),
  ('하체', '월 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('하체', '시티드 레그프레스', '머신', 'quads,glutes', 'hamstrings,adductors', '허리를 등받이에 붙이고, 무릎이 완전히 잠기기 직전까지만 밀어요'),
  ('하체', '닐링스쿼트(스미스)', '스미스', 'quads,glutes', 'hamstrings,abs,lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요'),
  ('하체', '힙하이크', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('하체', '스모 컨벤셔널 데드리프트', '바벨', 'quads,glutes,adductors', 'hamstrings,abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요'),
  ('하체', '포워드 런지', '맨몸', 'quads,glutes', 'hamstrings,adductors,calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요'),
  ('하체', '몬스터 워크', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('하체', '크랩 워크', '맨몸', 'glutes', 'adductors,obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요'),
  ('하체', '케이블 킥백', '케이블', 'glutes', 'hamstrings,lower_back', '허리를 꺾지 않고 엉덩이 힘으로 다리를 뒤로 뻗어요'),
  ('하체', '스패니쉬 스쿼트', '맨몸', 'quads,glutes', 'hamstrings,adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요')
  ) as v(body_part, name, eq, pm, sm, cue)
 where e.body_part = v.body_part and e.name = v.name and e.cue is null;

-- 운동 설명 피드백: 로그인한 사용자가 남기고, 본인이 남긴 것만 볼 수 있다 (운영자는 대시보드에서 확인)
create table if not exists public.exercise_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body_part text,
  name text not null check (char_length(name) between 1 and 60),
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.exercise_feedback enable row level security;
drop policy if exists exfb_insert on public.exercise_feedback;
drop policy if exists exfb_select on public.exercise_feedback;
create policy exfb_insert on public.exercise_feedback for insert to authenticated with check (user_id = auth.uid());
create policy exfb_select on public.exercise_feedback for select to authenticated using (user_id = auth.uid());

-- === migration_016_log_order.sql ===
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

-- === migration_017_sync_is_pt.sql ===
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
