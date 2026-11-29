# click-path 재현 테스트

홈·기록 화면의 버튼 흐름(저장 연타, 날짜 복원, 부위 칩, 추천 시작, 달력 이동)이 다시 깨지지 않는지 확인합니다.
서버에 연결하지 않고 `mock-supabase.js`(가짜 Supabase)로 `index.html`을 엽니다.

```bash
node tests/click-path/run.js
```

Playwright가 필요합니다. 홈·기록 화면의 버튼 동작을 바꾼 뒤에는 이 테스트를 돌려 보세요. 모두 통과하면 `N/N 통과`가 나오고, 하나라도 실패하면 종료 코드 1입니다.
