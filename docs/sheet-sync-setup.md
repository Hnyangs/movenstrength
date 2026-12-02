# 구글 시트 연동 설정 (한 번만)

회원 한 명 = 구글 시트 한 장. 믓과 시트가 **5분마다** 자동으로 맞춰집니다.
(믓 → 시트: 회원·PT 기록 반영 / 시트 → 믓: 시트에 쓴 PT 기록 가져오기)

## 시트 열 구성 (기존 그대로)
`Date, Work(부위), Exercise, w1..wN, r1..rN, pt, Feedback, Note` — 헤더 행은 1행이 아니어도 됩니다(Date·Exercise가 있는 행).
**`mm_id` 열이 자동으로 헤더 맨 오른쪽에 생깁니다.** 믓 기록의 ID이니 지우거나 고치지 마세요(숨김 열 처리해도 됩니다).
`Note`(비고) 열은 믓이 시트에 쓰지 않습니다. 시트의 Note는 담당 트레이너가 있는 회원에게만 가져오고, 회원에게는 보이지 않습니다.

## 이 시트 모양에 맞춘 점
- 표가 시트 오른쪽 열(예: CX~DO)에 있어도 됩니다. 탭 전체를 읽습니다.
- 날짜는 `2023-06-27(화)`처럼 요일이 붙어도 읽고, 믓이 쓸 때도 같은 모양(`2026-12-01(화)`)으로 씁니다. 무게는 `10kg`, 맨몸은 `-`로 씁니다.
- PT 표시 열의 머리글이 비어 있어도(마지막 r 열과 Feedback 사이의 이름 없는 열) 그 열을 PT 표시 열로 봅니다.
- 탭 이름은 보이는 그대로 적습니다(예: `Row data(홍정은)`).

## 동작 규칙
- 믓에서 쓴/고친 기록 → 시트 맨 아래에 추가 / 해당 행 갱신. 믓에서 지운 기록 → 시트의 행도 삭제.
- 시트에서 새로 쓴 행 → 믓 기록으로 가져옴(`pt` 열에 `PT`가 있으면 수업 기록). 이미 같은 날짜·운동·세트가 믓에 있으면 새로 만들지 않고 연결만 합니다.
- 시트에서 고친 PT 행 → 믓에 반영. 양쪽이 동시에 고쳤을 때는 **PT 기록은 시트가, 회원 기록은 믓이** 이깁니다.
- **시트에서 행을 지우면 다음 동기화(최대 5분)에 믓의 기록도 지워집니다.** 이미 시트와 한 번 맞춘 기록만 해당합니다(처음 가져온 기록 중 아직 맞추지 않은 것은 해당 없음). **행 삭제**뿐 아니라 **한 행의 데이터 칸(날짜·부위·운동·무게·횟수·피드백)을 전부 비운 경우**도 삭제로 봅니다(그 행의 `mm_id`도 비워 행을 다시 쓸 수 있게 합니다). 일부만 비운 행은 편집 중일 수 있어 지우지 않습니다. 한 번에 너무 많이(맞춘 기록의 10% 또는 5건 중 큰 수 초과) 사라지면 지우지 않고 카드에 안내합니다.
- 세트가 시트의 w/r 칸 수보다 많으면 넘치는 세트는 Feedback에 `[세트 초과: …]`로 덧붙입니다.

## 1. 구글 서비스 계정 만들기 (직접 하셔야 해요)
1. https://console.cloud.google.com 에서 프로젝트를 만들고(이미 있으면 사용), **API 및 서비스 → 라이브러리 → Google Sheets API → 사용**.
2. **IAM 및 관리자 → 서비스 계정 → 서비스 계정 만들기**. 이름은 `mm-sheet-sync` 등 아무거나. 역할은 비워 둬도 됩니다.
3. 만든 서비스 계정 → **키 → 키 추가 → 새 키 → JSON** 으로 키 파일을 내려받습니다. **이 파일은 비밀번호와 같으니 채팅·깃에 올리지 마세요.**
4. 키 파일 안의 `client_email`(예: `mm-sheet-sync@프로젝트.iam.gserviceaccount.com`)을 복사해 둡니다 → 이것이 시트에 공유할 이메일이고, `index.html` 맨 위 `const SHEET_BOT=''` 에 넣습니다(공개 이메일이라 괜찮습니다).

## 2. Supabase에 함수 배포
(개발 프로젝트 → 운영 프로젝트 순서로 각각)
1. SQL Editor에서 `supabase/migration_014_sheet_sync.sql` 실행.
2. Edge Function 시크릿 두 개 등록 (Dashboard → Edge Functions → Secrets):
   - `GOOGLE_SA_JSON` = 내려받은 JSON 파일의 **내용 전체**
   - `SYNC_SECRET` = 임의의 긴 문자열(예: 40자 이상 랜덤)
3. 함수 배포(대시보드로 하는 경우): Edge Functions → **Deploy a new function → Via Editor**, 이름 `sheet-sync`, 편집기에 `docs/sheet-sync-function.ts`(core+index를 합친 파일; 원본이 바뀌면 `node tests/sheet-sync/build-single.mjs`로 다시 만듦) 내용을 **통째로 붙여 넣고** Deploy → 함수 설정에서 **Verify JWT 끄기**.
   (CLI로 하는 경우) `supabase functions deploy sheet-sync --no-verify-jwt` (대시보드 편집기로 만든다면 `supabase/functions/sheet-sync/index.ts` 와 `core.mjs` 를 같은 함수에 넣고 **Verify JWT 끄기**)
4. 5분마다 부르기: Dashboard → Database → Extensions 에서 `pg_cron` 과 `pg_net` 을 켠 뒤 SQL Editor에서 (URL·SECRET은 본인 값으로):
```sql
select cron.schedule('sheet-sync', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<프로젝트-ref>.supabase.co/functions/v1/sheet-sync',
    headers := '{"Content-Type":"application/json","x-sync-secret":"<SYNC_SECRET>"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
```
   (멈추려면 `select cron.unschedule('sheet-sync');`)

## 3. 회원마다 연동
1. 회원의 구글 시트를 위 서비스 계정 이메일에 **편집자**로 공유.
2. 믓 → 회원 탭 → 회원 선택 → **구글 시트 연동** 카드에 시트 주소와 탭 이름(기본 `운동 기록`)을 넣고 `연동하기`.
3. 몇 분 안에 첫 동기화가 됩니다. 카드에 마지막 동기화 시각·결과가 보이고, 오류(공유 안 됨, 탭 이름 틀림 등)는 빨간 글씨로 나옵니다.

## 점검
- 함수를 바로 한 번 돌려 보려면: `curl -X POST https://<ref>.supabase.co/functions/v1/sheet-sync -H "x-sync-secret: <SYNC_SECRET>" -d '{}'` (회원 한 명만: `-d '{"member_id":"<uuid>"}'`)
- 순수 로직 테스트: `node tests/sheet-sync/core.test.mjs`
