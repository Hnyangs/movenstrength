// node tests/sheet-sync/build-single.mjs — Supabase 대시보드 편집기에 한 번에 붙여 넣을 수 있게
// core.mjs + index.ts 를 하나의 파일(docs/sheet-sync-function.ts)로 합친다. (CLI 배포는 원본 두 파일을 그대로 쓴다)
import fs from "node:fs";
const core = fs.readFileSync("supabase/functions/sheet-sync/core.mjs", "utf8").replace(/^export /gm, "");
const idx = fs.readFileSync("supabase/functions/sheet-sync/index.ts", "utf8")
  .replace(/^import \{[^}]*\} from "\.\/core\.mjs";\n/m, "");
const out = `// @ts-nocheck
// 자동 생성 파일 — supabase/functions/sheet-sync/{core.mjs,index.ts} 를 합친 것 (node tests/sheet-sync/build-single.mjs).
// Supabase 대시보드 > Edge Functions > Deploy a new function > Via Editor 에 이 내용을 통째로 붙여 넣는다.
// ===== core.mjs =====
${core}
// ===== index.ts =====
${idx}`;
fs.writeFileSync("docs/sheet-sync-function.ts", out);
console.log("docs/sheet-sync-function.ts", out.length, "bytes");
