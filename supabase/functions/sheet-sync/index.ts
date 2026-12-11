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
import { parseValues, plan, lastUsedRow, cellsForLog, rowForLog, logContent, contentHash, colLetter, MM_ID } from "./core.mjs";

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
