// @ts-nocheck
// 자동 생성 파일 — supabase/functions/sheet-sync/{core.mjs,index.ts} 를 합친 것 (node tests/sheet-sync/build-single.mjs).
// Supabase 대시보드 > Edge Functions > Deploy a new function > Via Editor 에 이 내용을 통째로 붙여 넣는다.
// ===== core.mjs =====
// 구글 시트 ↔ 믓 동기화의 순수 로직 (네트워크·DB 없음). Edge Function(index.ts)과 Node 테스트가 같이 쓴다.
//
// 시트 한 장 = 회원 한 명. 열 구성은 믓의 "구글 시트 기록 가져오기"와 같다:
//   Date, Work(부위), Exercise, w1..wN, r1..rN, pt, Feedback, Note  (+ mm_id: 믓 기록 ID, 없으면 자동으로 만든다)
//
// 동기화 규칙
//  · 기록마다 "마지막으로 맞춘 내용의 해시"(sheet_hash)를 DB에 둔다. 시트 쪽·DB 쪽이 각각 그 해시와 달라졌는지로
//    누가 고쳤는지 알아낸다(3-way). 한쪽만 바뀌면 그쪽이 이기고, 둘 다 바뀌면 PT 기록은 시트가, 회원 기록은 앱이 이긴다.
//  · 시트에 mm_id 없는 새 행은 믓에 가져오고(같은 날짜|운동|세트가 이미 있으면 새로 만들지 않고 연결만),
//    믓에만 있는 기록은 시트 맨 아래에 추가한다. 믓에서 지운 기록은 시트의 그 행도 지운다.
//  · 시트에서 행을 지워도 믓의 기록은 지우지 않는다(실수로 인한 데이터 손실 방지).
//  · Note(비고) 열은 시트에 쓰지 않는다. 시트의 Note는 담당 트레이너가 있는 회원에게만 가져온다
//    (DB 트리거가 PT 기록의 비고를 트레이너 전용으로 옮긴다).

const MM_ID = "mm_id";

// 53비트 해시(cyrb53) — Node와 Deno에서 같은 값이 나오는 순수 JS
function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const num = (x) => { const n = parseFloat(x); return Number.isFinite(n) ? n : 0; };

// 내용 정규형: 시트 행과 DB 기록을 같은 모양으로 맞춰 비교·해시한다
function canon({ date, part, exercise, sets, feedback, pt }) {
  return {
    d: String(date || "").slice(0, 10),
    p: String(part || "").trim(),
    e: String(exercise || "").trim(),
    s: (sets || []).map((x) => [Math.round(num(x.w) * 100) / 100, Math.round(num(x.r))]),
    f: String(feedback || "").replace(/[\x00-\x08]/g, "").trim(),
    pt: !!pt,
  };
}
const contentHash = (c) => hash53(JSON.stringify(c));
const logContent = (l) => canon({ date: l.log_date, part: l.part, exercise: l.exercise, sets: l.sets, feedback: l.feedback, pt: l.is_pt });
const dedupeKey = (c) => `${c.d}|${c.e}|${JSON.stringify(c.s)}`;

// 시트가 돌려주는 날짜 표기를 YYYY-MM-DD로
function normDate(v) {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})[.\-/\s]+(\d{1,2})[.\-/\s]+(\d{1,2})/);
  if (!m) return "";
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// 시트의 날짜 표기(2026-12-01(화))에 맞춰 쓴다
function fmtDate(d) {
  const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(d || "");
  return `${m[0]}(${"일월화수목금토"[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})`;
}
function colLetter(i) {   // 0 → A
  let s = ""; i += 1;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

// values(2차원 배열) → { hdr: 헤더 행 인덱스, cols: {...}, rows: [...] }
function parseValues(values) {
  const isH = (c, re) => re.test(String(c ?? "").trim());
  const hi = values.findIndex((r) => r.some((c) => isH(c, /^(date|날짜)$/i)) && r.some((c) => isH(c, /^(exercise|운동)$/i)));
  if (hi < 0) return null;
  const H = values[hi].map((c) => String(c ?? "").trim().toLowerCase());
  const find = (...n) => H.findIndex((h) => n.includes(h));
  const W = [], R = [];
  H.forEach((h, i) => { let m = h.match(/^w(\d+)$/); if (m) W[+m[1] - 1] = i; m = h.match(/^r(\d+)$/); if (m) R[+m[1] - 1] = i; });
  // pt 열: 머리글이 'pt'인 열. 머리글이 비어 있으면(마지막 r 열과 Feedback 사이의 이름 없는 열) 그 열을 PT 표시 열로 본다
  let ptCol = find("pt");
  const lastR = Math.max(-1, ...R.map((x, i) => (x == null ? -1 : x))), fbCol = find("feedback", "피드백");
  if (ptCol < 0 && lastR >= 0 && fbCol > lastR + 1 && H[lastR + 1] === "") ptCol = lastR + 1;
  const cols = {
    date: find("date", "날짜"), part: find("work", "부위"), ex: find("exercise", "운동"),
    pt: ptCol, fb: fbCol, note: find("note", "노트"), id: find(MM_ID), W, R,
    width: H.length,
  };
  const rows = [], skippedIds = [], cleared = [];
  for (let i = hi + 1; i < values.length; i++) {
    const r = values[i] || [];
    const cell = (c) => (c >= 0 ? String(r[c] ?? "").trim() : "");
    const date = normDate(cell(cols.date)), ex = cell(cols.ex), part = cell(cols.part);
    if (!date || !ex || !part) {
      const id = cell(cols.id);
      if (id) {
        // 데이터 칸이 전부 비어 있고 ID만 남은 행 = 내용을 지운 행(서식만 남은 빈 행). 일부만 비어 있으면 편집 중일 수 있으니 건드리지 않는다
        const data = [cols.date, cols.part, cols.ex, cols.pt, cols.fb, ...W, ...R].filter((c) => c != null && c >= 0);
        if (data.every((c) => !cell(c))) cleared.push({ id, rowNo: i + 1 }); else skippedIds.push(id);
      }
      continue;
    }
    const sets = [], memo = [];
    for (let k = 0; k < R.length; k++) {
      if (R[k] == null) continue;
      const rp = String(r[R[k]] ?? "").trim();
      if (!rp) continue;
      const mm = rp.match(/\d+(?:\.\d+)?/), w = W[k] != null ? String(r[W[k]] ?? "").trim() : "";
      let wt = 0;
      if (/^\d+(?:\.\d+)?\s*(kg)?$/i.test(w)) wt = parseFloat(w); else if (w && w !== "-") memo.push(w);
      sets.push({ w: wt, r: mm ? Math.round(parseFloat(mm[0])) : 0 });
    }
    if (!sets.length) { if (cell(cols.id)) skippedIds.push(cell(cols.id)); continue; }
    let fb = cell(cols.fb).replace(/[\x00-\x08]/g, "");
    if (memo.length) fb = (fb ? fb + " " : "") + "[무게메모: " + memo.join(", ") + "]";
    rows.push({
      rowNo: i + 1,   // 시트의 1부터 시작하는 행 번호
      mmId: cell(cols.id), content: canon({ date, part, exercise: ex, sets, feedback: fb, pt: /pt/i.test(cell(cols.pt)) }),
      note: cell(cols.note).replace(/[\x00-\x08]/g, ""),
    });
  }
  return { hdr: hi, header: values[hi], cols, rows, skippedIds, cleared };
}

// 머리글 아래에서 내용이 조금이라도 있는 마지막 행 번호(1부터). 읽지 못한 행(반복 수 없음·편집 중 등)도 '사용 중'으로 본다
function lastUsedRow(values, parsed) {
  let last = parsed.hdr + 1;
  for (let i = parsed.hdr + 1; i < values.length; i++) if ((values[i] || []).some((c) => String(c ?? "").trim() !== "")) last = i + 1;
  return last;
}

// 믓 기록 → 시트 셀 값들 (열 위치는 헤더에 맞춤). Note는 건드리지 않는다.
function cellsForLog(log, cols) {
  const c = logContent(log), cells = [];   // [{col, value}]
  const put = (col, value) => { if (col != null && col >= 0) cells.push({ col, value }); };
  put(cols.date, fmtDate(c.d)); put(cols.part, c.p); put(cols.ex, c.e); put(cols.pt, c.pt ? "PT" : ""); put(cols.fb, c.f);
  const maxSets = cols.R.filter((x) => x != null).length;
  let extra = "";
  c.s.forEach(([w, r], i) => {
    if (i < maxSets) { put(cols.W[i], w > 0 ? `${w}kg` : "-"); put(cols.R[i], r); }   // 시트 표기: 10kg / 맨몸은 -
    else extra += (extra ? ", " : "") + `${w > 0 ? w + "kg×" : ""}${r}회`;
  });
  for (let i = c.s.length; i < maxSets; i++) { put(cols.W[i], ""); put(cols.R[i], ""); }   // 줄어든 세트 칸은 비운다
  if (extra) { const f = cells.find((x) => x.col === cols.fb); if (f) f.value = (f.value ? f.value + " " : "") + `[세트 초과: ${extra}]`; }
  put(cols.id, log.id);
  return cells;
}
// 새 행(append)용: 열 너비만큼의 배열
function rowForLog(log, cols, width) {
  const row = new Array(width).fill("");
  for (const { col, value } of cellsForLog(log, cols)) row[col] = value;
  return row;
}

// ---- 한 번의 동기화 계획 ----
// parsed: parseValues 결과 / logs: 회원의 DB 기록 전부 / tombstones: [{log_id}] / opts.hasTrainer: 담당 트레이너 유무
function plan({ parsed, logs, tombstones = [], hasTrainer = false, deleteFromSheet = true }) {
  const byId = new Map(logs.map((l) => [l.id, l]));
  const byKey = new Map();
  for (const l of logs) { const k = dedupeKey(logContent(l)); (byKey.get(k) || byKey.set(k, []).get(k)).push(l); }
  const dead = new Set(tombstones.map((t) => t.log_id));
  const used = new Set();
  const ops = { dbInsert: [], dbUpdate: [], dbDelete: [], dbHash: [], dbSeq: [], rowUpdate: [], append: [], del: [], idCells: [], stats: {} };
  for (const id of parsed.skippedIds || []) used.add(id);

  // 내용을 비운 행: 앱에서 안 고친 기록이면 삭제로 보고(ID 칸도 비워 행을 재사용), 앱에서 고친 기록이면 앱 내용을 다시 쓴다
  for (const c of parsed.cleared || []) {
    const log = byId.get(c.id);
    if (!log) continue;
    used.add(log.id);
    const dbH = contentHash(logContent(log));
    if (log.sheet_hash && log.sheet_hash === dbH) {
      if (deleteFromSheet) { ops.dbDelete.push(log.id); ops.idCells.push({ rowNo: c.rowNo, id: "" }); }
    } else ops.rowUpdate.push({ rowNo: c.rowNo, log, hash: dbH });
  }
  for (const row of parsed.rows) {
    const h = contentHash(row.content);
    if (row.mmId && dead.has(row.mmId)) { ops.del.push(row.rowNo); used.add(row.mmId); continue; }   // 믓에서 지운 기록 → 시트 행 삭제
    const log = row.mmId ? byId.get(row.mmId) : null;
    if (log) {
      used.add(log.id);
      if (log.seq !== row.rowNo) ops.dbSeq.push({ id: log.id, seq: row.rowNo });   // 같은 날 순서 = 시트 행 순서
      const dbH = contentHash(logContent(log)), base = log.sheet_hash || "";
      const sheetChanged = h !== base, dbChanged = dbH !== base;
      if (!sheetChanged && !dbChanged) continue;
      if (h === dbH) { ops.dbHash.push({ id: log.id, hash: h }); continue; }   // 내용은 같고 해시만 다름 → 맞춰 둠
      const sheetWins = sheetChanged && (!dbChanged || !base || log.is_pt || row.content.pt);   // 기준(해시)이 없으면 시트 내용을 지킨다
      if (sheetWins) {
        ops.dbUpdate.push({ id: log.id, content: row.content, hash: h, note: hasTrainer && (log.is_pt || row.content.pt) ? row.note : undefined });
      } else {
        ops.rowUpdate.push({ rowNo: row.rowNo, log, hash: dbH });
      }
      continue;
    }
    if (row.mmId) continue;   // 다른 회원/삭제된 기록을 가리키는 낯선 ID — 건드리지 않는다
    // mm_id 없는 새 행: 같은 내용이 이미 믓에 있으면 연결만, 없으면 가져온다
    const cand = (byKey.get(dedupeKey(row.content)) || []).find((l) => !used.has(l.id));
    if (cand) { used.add(cand.id); if (cand.seq !== row.rowNo) ops.dbSeq.push({ id: cand.id, seq: row.rowNo }); ops.idCells.push({ rowNo: row.rowNo, id: cand.id });
      // 연결 기준(날짜·운동·세트)엔 PT 표시·피드백이 없으므로, 다르면 합쳐서 믓에 반영한다(시트의 PT 표시를 잃지 않게)
      const lc = logContent(cand), mc = { ...row.content, pt: !!(row.content.pt || lc.pt), f: row.content.f || lc.f };
      const mh = contentHash(mc);
      if (mh !== contentHash(lc)) ops.dbUpdate.push({ id: cand.id, content: mc, hash: mh, note: hasTrainer && mc.pt ? row.note : undefined });
      else ops.dbHash.push({ id: cand.id, hash: h });
      if (mh !== h) ops.rowUpdate.push({ rowNo: row.rowNo, log: { ...cand, is_pt: mc.pt, feedback: mc.f }, hash: mh });
      continue; }
    ops.dbInsert.push({ rowNo: row.rowNo, content: row.content, hash: h, note: hasTrainer ? row.note : "" });
  }
  // 믓에만 있고 시트에 없는(또는 고친) 기록 → 시트에 추가
  for (const l of logs) {
    if (used.has(l.id)) continue;
    if (dead.has(l.id)) continue;
    const dbH = contentHash(logContent(l));
    if (l.sheet_hash && l.sheet_hash === dbH) {   // 이미 시트와 맞춘 기록(그 뒤 믓에서 안 바꿈)인데 시트에서 행이 사라졌다 → 시트에서 지운 것이므로 믓에서도 지운다
      if (deleteFromSheet && parsed.rows.length > 0) ops.dbDelete.push(l.id);
      continue;
    }
    ops.append.push({ log: l, hash: dbH });
  }
  // 안전장치: 한 번에 너무 많이 지워지면(시트가 잘못 읽힌 경우 등) 지우지 않고 알린다
  const synced = logs.filter((l) => l.sheet_hash).length;
  const limit = Math.max(5, Math.ceil(synced * 0.1));
  let blocked = 0;
  if (ops.dbDelete.length > limit) { blocked = ops.dbDelete.length; ops.dbDelete = []; ops.idCells = ops.idCells.filter((c) => c.id); }   // 중단하면 ID 칸도 그대로 둔다
  ops.stats = { delDb: ops.dbDelete.length, blocked, insert: ops.dbInsert.length, update: ops.dbUpdate.length, rowUpdate: ops.rowUpdate.length, append: ops.append.length, del: ops.del.length, link: ops.idCells.filter((c) => c.id).length };
  return ops;
}

// ===== index.ts =====
// 구글 시트 ↔ 믓 동기화 (Supabase Edge Function, Deno)
//
// pg_cron이 5분마다 이 함수를 호출한다 (docs/sheet-sync-setup.md). 연동이 켜진 회원마다:
//   1) 시트를 읽어 새로 생긴/고친 행을 믓 기록으로 가져오고 (PT 기록은 시트가 원본)
//   2) 믓에서 쓴/고친/지운 기록을 시트에 반영한다 (모아서 한 번에 쓰므로 구글 호출은 회원당 몇 번뿐)
// 규칙과 순수 로직은 core.mjs (tests/sheet-sync/core.test.mjs 로 테스트).
//
// 필요한 시크릿 (Dashboard > Edge Functions > Secrets):
//   GOOGLE_SA_JSON : 구글 서비스 계정 키(JSON 전체)   SYNC_SECRET : cron이 헤더 x-sync-secret 으로 보내는 임의의 긴 문자열
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase가 자동으로 넣어 준다.
// 배포: supabase functions deploy sheet-sync --no-verify-jwt   (대시보드 편집기라면 "Verify JWT" 끄기. 대신 SYNC_SECRET 으로 보호)

import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Edge Function 시크릿 ${k}가 설정되지 않았어요`);
  return v;
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

// ---------- 구글 인증 (서비스 계정 JWT) ----------
const b64url = (buf: ArrayBuffer | string) => {
  const bytes = typeof buf === "string" ? new TextEncoder().encode(buf) : new Uint8Array(buf);
  let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function googleToken(): Promise<string> {
  const sa = JSON.parse(env("GOOGLE_SA_JSON"));
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64url(sig)}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("구글 인증 실패: " + (j.error_description || j.error || r.status));
  return j.access_token;
}

// ---------- Sheets API ----------
let TOKEN = "";
async function g(path: string, init: RequestInit = {}) {
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const t = await r.text();
  if (!r.ok) {
    if (r.status === 403 || r.status === 404) throw new Error("시트에 접근할 수 없어요. 시트를 서비스 계정 이메일에 편집자로 공유했는지 확인해 주세요");
    throw new Error(`구글 시트 오류 ${r.status}: ${t.slice(0, 200)}`);
  }
  return t ? JSON.parse(t) : {};
}
const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

// ---------- 회원 한 명 동기화 ----------
// 같은 날 순서(seq)를 한꺼번에 맞춘다 (migration_016 의 set_log_seq). 함수가 아직 없으면 조용히 건너뛴다
async function applySeq(sb: any, list: { id: string; seq: number }[]) {
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await sb.rpc("set_log_seq", { p: list.slice(i, i + 500) });
    if (error) { console.warn("seq 반영 건너뜀:", error.message); return; }
  }
}

async function syncOne(sb: any, link: any) {
  const sid = encodeURIComponent(link.sheet_id), tab = link.tab_name;
  const meta = await g(`${sid}?fields=sheets.properties(sheetId,title,gridProperties)`);
  const sheet = (meta.sheets || []).find((s: any) => s.properties.title === tab);
  if (!sheet) throw new Error(`시트에 '${tab}' 탭이 없어요`);
  const gid = sheet.properties.sheetId;

  const vr = await g(`${sid}/values/${encodeURIComponent(q(tab))}?valueRenderOption=FORMATTED_VALUE`);   // 탭 전체(표가 오른쪽 열에 있어도 읽는다)
  const values: string[][] = vr.values || [];
  const parsed = parseValues(values);
  if (!parsed) throw new Error("시트에서 Date, Exercise 헤더 행을 찾지 못했어요");

  // mm_id 열이 없으면 헤더 맨 오른쪽에 만든다
  if (parsed.cols.id < 0) {
    const col = parsed.header.length;
    await g(`${sid}/values/${encodeURIComponent(`${q(tab)}!${colLetter(col)}${parsed.hdr + 1}`)}?valueInputOption=RAW`, {
      method: "PUT", body: JSON.stringify({ values: [[MM_ID]] }),
    });
    parsed.cols.id = col; parsed.cols.width = col + 1;
    // 처음 만들 때만 열을 숨긴다 (사용자가 나중에 펼쳐도 다시 숨기지 않는다). 실패해도 동기화는 계속한다
    try {
      await g(`${sid}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ updateDimensionProperties: {
        range: { sheetId: gid, dimension: "COLUMNS", startIndex: col, endIndex: col + 1 },
        properties: { hiddenByUser: true }, fields: "hiddenByUser" } }] }) });
    } catch (_e) { /* 숨기기는 선택 사항 */ }
  }
  const width = Math.max(parsed.cols.width, parsed.cols.id + 1);

  // 믓 쪽 데이터
  const logs: any[] = [];
  let hasSeq = true;   // migration_016(seq 열) 적용 여부 — 아직이면 순서 맞춤만 건너뛴다
  for (let from = 0; ; from += 1000) {
    let r = await sb.from("workout_logs")
      .select("id,log_date,part,exercise,sets,feedback,is_pt,imported,sheet_hash,seq,created_at")
      .eq("user_id", link.member_id).order("log_date").order("id").range(from, from + 999);
    if (r.error && /seq/.test(r.error.message)) {
      hasSeq = false;
      r = await sb.from("workout_logs")
        .select("id,log_date,part,exercise,sets,feedback,is_pt,imported,sheet_hash,created_at")
        .eq("user_id", link.member_id).order("log_date").order("id").range(from, from + 999);
    }
    if (r.error) throw new Error(r.error.message);
    logs.push(...r.data);
    if (r.data.length < 1000) break;
  }
  // 같은 날 순서: seq(없으면 저장 시각 → id)가 작은 것부터. 시트에 추가되는 순서도 이 순서를 따른다
  const ord = (a: any, b: any) => {
    const x = a.seq == null, y = b.seq == null;
    if (x !== y) return x ? -1 : 1;
    if (!x && a.seq !== b.seq) return a.seq - b.seq;
    return String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.id).localeCompare(String(b.id));
  };
  logs.sort((a, b) => (a.log_date < b.log_date ? -1 : a.log_date > b.log_date ? 1 : ord(a, b)));
  const { data: tombs } = await sb.from("sheet_tombstones").select("log_id").eq("member_id", link.member_id);
  const { data: prof } = await sb.from("profiles").select("trainer_id,former_trainer_id").eq("id", link.member_id).maybeSingle();
  const hasTrainer = !!(prof?.trainer_id || prof?.former_trainer_id);

  const ops = plan({ parsed, logs, tombstones: tombs || [], hasTrainer });
  const idCells = [...ops.idCells];

  // 1) 믓 DB 쓰기
  for (let i = 0; i < ops.dbInsert.length; i += 300) {
    const chunk = ops.dbInsert.slice(i, i + 300);
    const rows = chunk.map((o: any) => ({
      user_id: link.member_id, log_date: o.content.d, part: o.content.p, exercise: o.content.e,
      sets: o.content.s.map(([w, r]: number[]) => ({ w, r })), feedback: o.content.f, note: o.note || "",
      is_pt: o.content.pt, imported: true, sheet_hash: o.hash, ...(hasSeq ? { seq: o.rowNo } : {}),
    }));
    const { data, error } = await sb.from("workout_logs").insert(rows).select("id");
    if (error) throw new Error("믓 기록 저장 실패: " + error.message);
    data.forEach((d: any, k: number) => idCells.push({ rowNo: chunk[k].rowNo, id: d.id }));
    // 새 운동 이름은 운동 목록에도 넣는다 (이미 있으면 무시)
    const names = [...new Map(chunk.map((o: any) => [o.content.p + "|" + o.content.e, { body_part: o.content.p, name: o.content.e }])).values()];
    await sb.from("exercises").upsert(names, { onConflict: "body_part,name", ignoreDuplicates: true });
  }
  for (const u of ops.dbUpdate) {
    const patch: any = {
      log_date: u.content.d, part: u.content.p, exercise: u.content.e,
      sets: u.content.s.map(([w, r]: number[]) => ({ w, r })), feedback: u.content.f, sheet_hash: u.hash, is_pt: u.content.pt,
    };
    if (u.note !== undefined) patch.note = u.note;
    const { error } = await sb.from("workout_logs").update(patch).eq("id", u.id);
    if (error) throw new Error("믓 기록 수정 실패: " + error.message);
  }
  for (const h of ops.dbHash) await sb.from("workout_logs").update({ sheet_hash: h.hash }).eq("id", h.id);
  // 시트에서 지운 행 → 믓 기록 삭제 (삭제 트리거가 남기는 표시는 아래에서 정리된다)
  for (let i = 0; i < ops.dbDelete.length; i += 200) {
    const { error } = await sb.from("workout_logs").delete().in("id", ops.dbDelete.slice(i, i + 200));
    if (error) throw new Error("믓 기록 삭제 실패: " + error.message);
  }
  if (ops.dbDelete.length) await sb.from("sheet_tombstones").delete().in("log_id", ops.dbDelete);
  if (hasSeq) await applySeq(sb, ops.dbSeq);

  // 2) 시트 쓰기: 셀 갱신(행 번호가 바뀌기 전) → 행 삭제(아래부터) → 맨 아래에 추가
  const data: { range: string; values: unknown[][] }[] = [];
  if (idCells.length) {   // mm_id 열은 한 덩어리로 쓴다 (기존 값은 그대로 두고 새 ID만 채움)
    const rowsN = Math.max(...idCells.map((c) => c.rowNo)), minRow = Math.min(...idCells.map((c) => c.rowNo));
    const colV: string[][] = [];
    for (let r = minRow; r <= rowsN; r++) colV.push([String(values[r - 1]?.[parsed.cols.id] ?? "")]);
    idCells.forEach((c) => (colV[c.rowNo - minRow] = [c.id]));
    const L = colLetter(parsed.cols.id);
    data.push({ range: `${q(tab)}!${L}${minRow}:${L}${rowsN}`, values: colV });
  }
  for (const u of ops.rowUpdate) {
    for (const cell of cellsForLog(u.log, parsed.cols)) {
      if (cell.col === parsed.cols.fb && cell.value === "") continue;   // 시트의 피드백을 빈 값으로 지우지 않는다
      data.push({ range: `${q(tab)}!${colLetter(cell.col)}${u.rowNo}`, values: [[cell.value]] });
    }
  }
  if (data.length) await g(`${sid}/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });

  if (ops.del.length) {
    const rows = [...new Set(ops.del as number[])].sort((a, b) => b - a);
    await g(`${sid}:batchUpdate`, {
      method: "POST", body: JSON.stringify({
        requests: rows.map((r) => ({ deleteDimension: { range: { sheetId: gid, dimension: "ROWS", startIndex: r - 1, endIndex: r } } })),
      }),
    });
  }
  if (ops.append.length) {
    // 표 모양(서식·드롭다운이 있는 빈 행)을 그대로 쓰도록, 마지막 기록 바로 아래 빈 행에 열 순서대로 채운다
    const delSet = new Set(ops.del as number[]);
    const delN = delSet.size;
    // 읽지 못한 행도 포함해 내용이 있는 마지막 행 아래에만 추가한다(기존 시트 내용을 덮어쓰지 않음)
    const vals2 = values.map((r, i) => (delSet.has(i + 1) ? [] : r));
    let last = lastUsedRow(vals2, parsed);
    let next = last - [...delSet].filter((r) => r < last).length + 1;
    const need = next + ops.append.length - 1, have = (sheet.properties.gridProperties?.rowCount ?? 1000) - delN;
    if (need > have) {
      await g(`${sid}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ appendDimension: { sheetId: gid, dimension: "ROWS", length: need - have } }] }) });
    }
    const seqs: { id: string; seq: number }[] = [];
    const rowsData = ops.append.map((a: any) => {
      const cells = cellsForLog(a.log, parsed.cols);
      const lo = Math.min(...cells.map((c: any) => c.col)), hi = Math.max(...cells.map((c: any) => c.col));
      const arr = new Array(hi - lo + 1).fill("");
      for (const c of cells) arr[c.col - lo] = c.value;
      seqs.push({ id: a.log.id, seq: next });
      return { range: `${q(tab)}!${colLetter(lo)}${next}:${colLetter(hi)}${next++}`, values: [arr] };
    });
    await g(`${sid}/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: rowsData }) });
    if (hasSeq) await applySeq(sb, seqs);
  }

  // 3) 맞춘 기록의 해시 저장, 처리한 삭제 표시 정리
  for (const a of ops.append) await sb.from("workout_logs").update({ sheet_hash: a.hash }).eq("id", a.log.id);
  for (const u of ops.rowUpdate) await sb.from("workout_logs").update({ sheet_hash: u.hash }).eq("id", u.log.id);
  if (tombs?.length) await sb.from("sheet_tombstones").delete().in("log_id", tombs.map((t: any) => t.log_id));
  return ops.stats;
}

Deno.serve(async (req) => {
  try {
    if (req.headers.get("x-sync-secret") !== env("SYNC_SECRET")) return json({ error: "unauthorized" }, 401);
    const body = await req.json().catch(() => ({}));
    const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
    let qy = sb.from("sheet_links").select("*").eq("enabled", true);
    if (body.member_id) qy = qy.eq("member_id", body.member_id);
    const { data: links, error } = await qy;
    if (error) throw new Error(error.message);
    if (!links?.length) return json({ ok: true, synced: 0 });
    TOKEN = await googleToken();

    const out: unknown[] = [];
    for (const link of links) {
      // 겹쳐 도는 것을 막는 잠금(4분)
      const until = new Date(Date.now() + 4 * 60_000).toISOString();
      const { data: got } = await sb.from("sheet_links").update({ lock_until: until }).eq("member_id", link.member_id)
        .or(`lock_until.is.null,lock_until.lt.${new Date().toISOString()}`).select("member_id");
      if (!got?.length) { out.push({ member_id: link.member_id, skipped: "다른 동기화가 진행 중" }); continue; }
      try {
        const stats = await syncOne(sb, link);
        await sb.from("sheet_links").update({ last_sync_at: new Date().toISOString(), last_error: stats.blocked ? `시트에서 ${stats.blocked}건이 한꺼번에 사라져 지우지 않았어요. 시트를 확인해 주세요` : null, last_stats: stats, lock_until: null }).eq("member_id", link.member_id);
        out.push({ member_id: link.member_id, ok: true, stats });
      } catch (e) {
        const msg = String((e as Error).message || e).slice(0, 300);
        await sb.from("sheet_links").update({ last_error: msg, last_sync_at: new Date().toISOString(), lock_until: null }).eq("member_id", link.member_id);
        out.push({ member_id: link.member_id, ok: false, error: msg });
      }
    }
    return json({ ok: true, results: out });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
