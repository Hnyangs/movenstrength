// node tests/sheet-sync/core.test.mjs  — 시트 동기화 순수 로직 테스트 (네트워크 없음)
import assert from "node:assert/strict";
import { parseValues, plan, lastUsedRow, cellsForLog, rowForLog, logContent, contentHash, canon, normDate, colLetter, hash53 } from "../../supabase/functions/sheet-sync/core.mjs";

let n = 0;
const t = (name, fn) => { try { fn(); n++; console.log("PASS", name); } catch (e) { console.log("FAIL", name, "\n", e.message); process.exitCode = 1; } };

const HEAD = ["", "Date", "Work", "Exercise", "w1", "r1", "w2", "r2", "w3", "r3", "pt", "Feedback", "Note", "mm_id"];
const sheet = (...rows) => [["제목줄"], HEAD, ...rows];
const L = (o) => ({ id: "id" + (o.k || 1), log_date: "2026-11-20", part: "가슴", exercise: "벤치프레스", sets: [{ w: 40, r: 10 }, { w: 40, r: 8 }], feedback: "", is_pt: false, imported: false, sheet_hash: null, ...o });

t("날짜 표기 정규화", () => {
  assert.equal(normDate("2026-11-20"), "2026-11-20");
  assert.equal(normDate("2026. 11. 5"), "2026-11-05");
  assert.equal(normDate("2026/1/3"), "2026-01-03");
  assert.equal(normDate("월요일"), "");
});
t("열 문자", () => { assert.equal(colLetter(0), "A"); assert.equal(colLetter(25), "Z"); assert.equal(colLetter(26), "AA"); });
t("해시는 안정적이고 내용이 다르면 달라진다", () => {
  const a = contentHash(logContent(L({}))), b = contentHash(logContent(L({ sets: [{ w: 40, r: 10 }, { w: 42.5, r: 8 }] })));
  assert.equal(a, contentHash(logContent(L({})))); assert.notEqual(a, b); assert.equal(hash53("x"), hash53("x"));
});
t("헤더가 1행이 아니어도 찾고, 세트·무게메모·pt를 읽는다", () => {
  const p = parseValues(sheet(["", "2026. 11. 20", "가슴", "벤치프레스", "40", "10", "40kg", "8", "맨몸", "5", "PT", "좋아요", "다음엔 증량", ""]));
  assert.equal(p.hdr, 1); assert.equal(p.rows.length, 1);
  const r = p.rows[0];
  assert.equal(r.rowNo, 3); assert.equal(r.content.d, "2026-11-20"); assert.equal(r.content.pt, true);
  assert.deepEqual(r.content.s, [[40, 10], [40, 8], [0, 5]]);
  assert.ok(r.content.f.includes("무게메모: 맨몸")); assert.equal(r.note, "다음엔 증량");
});
t("부위·운동·날짜·횟수가 없는 행은 건너뛴다", () => {
  const p = parseValues(sheet(["", "2026-11-20", "", "벤치프레스", "40", "10"], ["", "", "가슴", "벤치", "40", "10"], ["", "2026-11-20", "가슴", "벤치", "40", ""]));
  assert.equal(p.rows.length, 0);
});
t("첫 동기화: 같은 기록은 연결만, 시트에만 있는 건 가져오고, 믓에만 있는 건 시트에 추가", () => {
  const dbSame = L({ k: 1 }), dbOnly = L({ k: 2, log_date: "2026-11-22", exercise: "스쿼트", part: "하체" });
  const p = parseValues(sheet(
    ["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "", "", ""],      // = dbSame
    ["", "2026-11-21", "등", "랫풀다운", "30", "12", "", "", "", "", "PT", "굿", "비고", ""],      // 시트에만
  ));
  const o = plan({ parsed: p, logs: [dbSame, dbOnly], hasTrainer: true });
  assert.equal(o.idCells.length, 1); assert.equal(o.idCells[0].id, "id1");
  assert.equal(o.dbInsert.length, 1); assert.equal(o.dbInsert[0].content.e, "랫풀다운"); assert.equal(o.dbInsert[0].note, "비고");
  assert.equal(o.append.length, 1); assert.equal(o.append[0].log.id, "id2");
  assert.equal(o.dbUpdate.length + o.rowUpdate.length + o.del.length, 0);
});
t("담당 트레이너가 없으면 시트 Note는 가져오지 않는다", () => {
  const p = parseValues(sheet(["", "2026-11-21", "등", "랫풀다운", "30", "12", "", "", "", "", "PT", "", "비밀", ""]));
  assert.equal(plan({ parsed: p, logs: [], hasTrainer: false }).dbInsert[0].note, "");
});
t("동기화 후에는 아무 일도 없다(멱등)", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  const p = parseValues(sheet(["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "", "", "id1"]));
  const o = plan({ parsed: p, logs: [l] });
  assert.deepEqual(o.stats, { delDb: 0, blocked: 0, insert: 0, update: 0, rowUpdate: 0, append: 0, del: 0, link: 0 });
});
t("앱에서만 고쳤으면 시트 행을 갱신(rowUpdate)", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  const edited = { ...l, sets: [{ w: 42.5, r: 10 }, { w: 40, r: 8 }] };
  const p = parseValues(sheet(["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "", "", "id1"]));
  const o = plan({ parsed: p, logs: [edited] });
  assert.equal(o.rowUpdate.length, 1); assert.equal(o.rowUpdate[0].rowNo, 3); assert.equal(o.dbUpdate.length, 0);
});
t("시트에서만 고쳤으면 믓을 갱신(dbUpdate)", () => {
  const l = L({ k: 1, is_pt: true }); l.sheet_hash = contentHash(logContent(l));
  const p = parseValues(sheet(["", "2026-11-20", "가슴", "벤치프레스", "45", "10", "40", "8", "", "", "PT", "", "", "id1"]));
  const o = plan({ parsed: p, logs: [l], hasTrainer: true });
  assert.equal(o.dbUpdate.length, 1); assert.deepEqual(o.dbUpdate[0].content.s[0], [45, 10]); assert.equal(o.rowUpdate.length, 0);
});
t("양쪽이 다 고쳤으면: PT 기록은 시트가, 회원 기록은 앱이 이긴다", () => {
  const base = L({ k: 1, is_pt: true }); const h0 = contentHash(logContent(base));
  const dbEdit = { ...base, sheet_hash: h0, feedback: "앱에서 고침" };
  const row = ["", "2026-11-20", "가슴", "벤치프레스", "45", "10", "40", "8", "", "", "PT", "", "", "id1"];
  assert.equal(plan({ parsed: parseValues(sheet(row)), logs: [dbEdit], hasTrainer: true }).dbUpdate.length, 1);   // PT → 시트
  const member = { ...L({ k: 1 }), sheet_hash: contentHash(logContent(L({ k: 1 }))), feedback: "앱에서 고침" };
  const row2 = row.slice(); row2[10] = "";
  const o2 = plan({ parsed: parseValues(sheet(row2)), logs: [member] });
  assert.equal(o2.rowUpdate.length, 1); assert.equal(o2.dbUpdate.length, 0);   // 회원 → 앱
});
t("믓에서 지운 기록은 시트 행을 지운다", () => {
  const p = parseValues(sheet(["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "", "", "", "", "", "", "", "idX"]));
  const o = plan({ parsed: p, logs: [], tombstones: [{ log_id: "idX" }] });
  assert.deepEqual(o.del, [3]);
});
t("시트에서 행을 지워도 믓 기록은 남고, 이미 맞춘 기록은 시트에 다시 만들지 않는다", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  const o = plan({ parsed: parseValues(sheet()), logs: [l] });
  assert.equal(o.append.length, 0); assert.equal(o.dbInsert.length, 0);
});
t("시트에서 지운 행은 믓에서도 지운다(이미 맞춘 기록만)", () => {
  const keep = L({ k: 1 }), gone = L({ k: 2, exercise: "스쿼트", part: "하체" }), fresh = L({ k: 3, exercise: "데드", part: "등" });
  keep.sheet_hash = contentHash(logContent(keep)); gone.sheet_hash = contentHash(logContent(gone));
  const row = ["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "", "", "id1"];
  const o = plan({ parsed: parseValues(sheet(row)), logs: [keep, gone, fresh] });
  assert.deepEqual(o.dbDelete, ["id2"]);                       // 맞춘 적 있고 시트에서 사라진 기록만
  assert.equal(o.append.length, 1); assert.equal(o.append[0].log.id, "id3");   // 시트에 아직 없는 새 기록은 추가
  assert.equal(o.stats.delDb, 1);
});
t("내용을 일부만 비운 행(ID는 남음)은 편집 중일 수 있어 지우지 않는다", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  const o = plan({ parsed: parseValues(sheet(["", "2026-11-20", "가슴", "", "40", "10", "", "", "", "", "", "", "", "id1"])), logs: [l, L({ k: 9 })] });
  assert.equal(o.dbDelete.length, 0);
});
t("데이터 칸을 전부 비우고 ID만 남은 행은 삭제로 보고 ID 칸도 비운다", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  const o = plan({ parsed: parseValues(sheet(["", "", "", "", "", "", "", "", "", "", "", "", "", "id1"])), logs: [l, L({ k: 9 })] });
  assert.deepEqual(o.dbDelete, ["id1"]); assert.deepEqual(o.idCells, [{ rowNo: 3, id: "" }]); assert.equal(o.stats.link, 0);
});
t("전부 비운 행이라도 앱에서 고친 기록이면 지우지 않고 앱 내용을 다시 쓴다", () => {
  const l = L({ k: 1 }); l.sheet_hash = "옛해시";
  const o = plan({ parsed: parseValues(sheet(["", "", "", "", "", "", "", "", "", "", "", "", "", "id1"])), logs: [l] });
  assert.equal(o.dbDelete.length, 0); assert.equal(o.rowUpdate.length, 1);
});
t("믓에서 고친 기록은 시트에서 행이 사라져도 지우지 않고 다시 시트에 쓴다", () => {
  const l = L({ k: 1 }); l.sheet_hash = "옛해시";
  const o = plan({ parsed: parseValues(sheet(["", "2026-11-20", "등", "로우", "10", "10", "", "", "", "", "", "", "", "남의id"])), logs: [l] });
  assert.equal(o.dbDelete.length, 0); assert.equal(o.append.length, 1);
});
t("한 번에 너무 많이 사라지면 지우지 않고 알린다", () => {
  const logs = Array.from({ length: 40 }, (_, i) => { const l = L({ k: i + 10, log_date: "2026-10-" + String(i % 28 + 1).padStart(2, "0") }); l.sheet_hash = contentHash(logContent(l)); return l; });
  const keepRow = ["", "2026-01-01", "가슴", "벤치프레스", "40", "10", "", "", "", "", "", "", "", "id999"];
  const o = plan({ parsed: parseValues(sheet(keepRow)), logs });
  assert.equal(o.dbDelete.length, 0); assert.ok(o.stats.blocked >= 39);
});
t("시트가 비어 있으면(읽기 실패 등) 아무것도 지우지 않는다", () => {
  const l = L({ k: 1 }); l.sheet_hash = contentHash(logContent(l));
  assert.equal(plan({ parsed: parseValues(sheet()), logs: [l] }).dbDelete.length, 0);
});
t("낯선 mm_id 행은 건드리지 않는다", () => {
  const o = plan({ parsed: parseValues(sheet(["", "2026-11-20", "가슴", "벤치프레스", "40", "10", "", "", "", "", "", "", "", "남의id"])), logs: [] });
  assert.equal(o.dbInsert.length + o.del.length + o.idCells.length, 0);
});
t("셀 쓰기: 열 위치에 맞게, Note는 쓰지 않고, 세트가 넘치면 피드백에 덧붙인다", () => {
  const cols = parseValues(sheet()).cols;
  const log = L({ k: 1, is_pt: true, sets: [{ w: 40, r: 5 }, { w: 40, r: 5 }, { w: 42.5, r: 4 }, { w: 45, r: 3 }], feedback: "굿" });
  const cells = cellsForLog(log, cols);
  const by = (c) => cells.find((x) => x.col === c)?.value;
  assert.equal(by(cols.date), "2026-11-20(금)"); assert.equal(by(cols.pt), "PT"); assert.equal(by(cols.id), "id1");
  assert.equal(by(cols.W[2]), "42.5kg"); assert.equal(by(cols.W[0]), "40kg"); assert.equal(by(cols.R[2]), 4);
  assert.ok(String(by(cols.fb)).includes("세트 초과: 45kg×3회"));
  assert.ok(!cells.some((x) => x.col === cols.note));
  const row = rowForLog(log, cols, 14);
  assert.equal(row.length, 14); assert.equal(row[cols.ex], "벤치프레스");
});
t("줄어든 세트 칸은 비운다", () => {
  const cols = parseValues(sheet()).cols;
  const cells = cellsForLog(L({ k: 1, sets: [{ w: 40, r: 10 }] }), cols);
  assert.equal(cells.find((x) => x.col === cols.R[1]).value, ""); assert.equal(cells.find((x) => x.col === cols.W[1]).value, "");
});
t("사용자 시트 모양: 표가 오른쪽 열에 있고, 날짜에 요일이 붙고, 무게가 10kg·-이고, PT 열 머리글이 비어 있다", () => {
  const lead = new Array(100).fill("");
  const H2 = [...lead, "Date", "Work", "Exercise", "w1", "w2", "r1", "r2", "", "Feedback", "Note"];
  const row = (d, w1, r1, pt) => [...lead, d, "가슴", "벤치프레스(플랫)", w1, "-", r1, "12", pt || "", "", ""];
  const p = parseValues([["제목"], [], [], [], H2, row("2023-07-06(목)", "20kg", "20"), row("2023-07-07(금)", "30kg", "12", "PT")]);
  assert.equal(p.rows.length, 2); assert.equal(p.cols.date, 100); assert.equal(p.cols.pt, 107);
  assert.equal(p.rows[0].content.d, "2023-07-06"); assert.deepEqual(p.rows[0].content.s, [[20, 20], [0, 12]]);
  assert.equal(p.rows[0].content.pt, false); assert.equal(p.rows[1].content.pt, true);
  const cells = cellsForLog({ id: "z", log_date: "2026-12-01", part: "가슴", exercise: "푸쉬업", sets: [{ w: 0, r: 15 }], feedback: "", is_pt: true }, p.cols);
  assert.equal(cells.find((x) => x.col === 100).value, "2026-12-01(화)"); assert.equal(cells.find((x) => x.col === p.cols.W[0]).value, "-");
  assert.equal(cells.find((x) => x.col === 107).value, "PT");
});
t("같은 날 순서: 시트 행 번호가 seq 로 맞춰지고, 이미 맞으면 건드리지 않는다", () => {
  const mk = (k, seq) => L({ k, seq, sheet_hash: contentHash(logContent(L({ k }))) });
  const rowOf = (k) => ["", "2026. 11. 20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "", "", "id" + k];
  const p = parseValues(sheet(rowOf(2), rowOf(1)));   // 시트 순서: id2(3행) → id1(4행)
  const o = plan({ parsed: p, logs: [mk(1, 1), mk(2, null)] });
  assert.deepEqual(o.dbSeq.sort((a, b) => a.seq - b.seq), [{ id: "id2", seq: 3 }, { id: "id1", seq: 4 }]);
  const o2 = plan({ parsed: p, logs: [mk(1, 4), mk(2, 3)] });
  assert.equal(o2.dbSeq.length, 0);
});
t("읽지 못한 행(반복 수 없음)도 사용 중으로 보고 그 아래에만 추가한다", () => {
  const v = sheet(["", "2026. 11. 20", "가슴", "벤치프레스", "40", "10", "", "", "", "", "", "", "", "id1"], ["", "2026. 11. 21", "등", "랫풀다운", "", "", "", "", "", "", "PT", "피드백만 있음", "", ""], [], []);
  const p = parseValues(v);
  assert.equal(p.rows.length, 1);
  assert.equal(lastUsedRow(v, p), 4);
});
t("해시 기준이 없는 기록은 시트 내용이 이긴다", () => {
  const row = ["", "2026. 11. 20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "", "시트 피드백", "", "id1"];
  const o = plan({ parsed: parseValues(sheet(row)), logs: [L({ k: 1, feedback: "", sheet_hash: null })] });
  assert.equal(o.dbUpdate.length, 1); assert.equal(o.rowUpdate.length, 0);
});
t("ID 없는 시트 행이 PT 표시 없는 믓 기록과 연결되면 PT 표시를 믓에 반영한다(시트 PT가 지워지지 않게)", () => {
  const row = ["", "2026. 11. 20", "가슴", "벤치프레스", "40", "10", "40", "8", "", "", "pt", "", "", ""];
  const o = plan({ parsed: parseValues(sheet(row)), logs: [L({ k: 1, is_pt: false, sheet_hash: null })] });
  assert.equal(o.dbUpdate.length, 1); assert.equal(o.dbUpdate[0].content.pt, true); assert.equal(o.idCells.length, 1);
});
console.log(`\n${n}개 통과`);
