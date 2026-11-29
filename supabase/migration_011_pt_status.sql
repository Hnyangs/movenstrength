-- 011: PT 상태 정리 — 예정 / 진행중 / 완료 / 수정
-- 진행중·완료는 시간으로 앱이 자동 계산하고, 일정을 고치면 시작 전까지 '수정'으로 표시한다.
-- 회원의 PT 신청 기능은 없어졌다(트레이너만 일정 등록·수정·삭제). 여러 번 실행해도 안전.
alter table public.pt_schedules add column if not exists modified boolean not null default false;

-- 회원 PT 신청/취소 정책 제거 + 남은 신청·취소 행 정리
drop policy if exists pt_member_request on public.pt_schedules;
drop policy if exists pt_member_cancel on public.pt_schedules;
delete from public.pt_schedules where status = 'canceled';
update public.pt_schedules set status = 'scheduled' where status = 'requested';
