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

export const MM_ID = "mm_id";

// 53비트 해시(cyrb53) — Node와 Deno에서 같은 값이 나오는 순수 JS
export function hash53(str, seed = 0) {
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
export function canon({ date, part, exercise, sets, feedback, pt }) {
  return {
    d: String(date || "").slice(0, 10),
    p: String(part || "").trim(),
    e: String(exercise || "").trim(),
    s: (sets || []).map((x) => [Math.round(num(x.w) * 100) / 100, Math.round(num(x.r))]),
    f: String(feedback || "").replace(/[\x00-\x08]/g, "").trim(),
    pt: !!pt,
  };
}
export const contentHash = (c) => hash53(JSON.stringify(c));
export const logContent = (l) => canon({ date: l.log_date, part: l.part, exercise: l.exercise, sets: l.sets, feedback: l.feedback, pt: l.is_pt });
export const dedupeKey = (c) => `${c.d}|${c.e}|${JSON.stringify(c.s)}`;

// 시트가 돌려주는 날짜 표기를 YYYY-MM-DD로
export function normDate(v) {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})[.\-/\s]+(\d{1,2})[.\-/\s]+(\d{1,2})/);
  if (!m) return "";
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// 시트의 날짜 표기(2026-12-01(화))에 맞춰 쓴다
export function fmtDate(d) {
  const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(d || "");
  return `${m[0]}(${"일월화수목금토"[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})`;
}
export function colLetter(i) {   // 0 → A
  let s = ""; i += 1;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

// values(2차원 배열) → { hdr: 헤더 행 인덱스, cols: {...}, rows: [...] }
export function parseValues(values) {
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
export function lastUsedRow(values, parsed) {
  let last = parsed.hdr + 1;
  for (let i = parsed.hdr + 1; i < values.length; i++) if ((values[i] || []).some((c) => String(c ?? "").trim() !== "")) last = i + 1;
  return last;
}

// 믓 기록 → 시트 셀 값들 (열 위치는 헤더에 맞춤). Note는 건드리지 않는다.
export function cellsForLog(log, cols) {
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
export function rowForLog(log, cols, width) {
  const row = new Array(width).fill("");
  for (const { col, value } of cellsForLog(log, cols)) row[col] = value;
  return row;
}

// ---- 한 번의 동기화 계획 ----
// parsed: parseValues 결과 / logs: 회원의 DB 기록 전부 / tombstones: [{log_id}] / opts.hasTrainer: 담당 트레이너 유무
export function plan({ parsed, logs, tombstones = [], hasTrainer = false, deleteFromSheet = true }) {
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
