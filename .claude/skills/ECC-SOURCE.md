# 설치한 외부 스킬 출처

이 폴더의 스킬은 공식 저장소 https://github.com/affaan-m/ECC (MIT License) 에서 **원본 그대로** 복사했습니다.

- 기준 커밋: 4adeee6732a12d1540f49a4d50a38ce8c97f9a53
- 설치한 스킬: click-path-audit, security-review, safety-guard, production-audit, frontend-design-direction
- 훅(hooks), settings.json 수정, 자동 실행 설정은 넣지 않았습니다. 스킬은 Claude가 필요할 때 읽는 지침 파일입니다.
- safety-guard는 "강제 차단"이 아니라 Claude가 따르는 안내 규칙입니다.
- frontend-design-direction/scripts/check-evidence.js 는 파일을 읽기만 하는 점검 스크립트이며 Claude가 직접 호출할 때만 실행됩니다.
- 제거하려면 해당 스킬 폴더를 지우면 됩니다.

---

MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
