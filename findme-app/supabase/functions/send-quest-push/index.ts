/**
 * 찾아줘 👀 — 💌 편지(FCM) 푸시 알림 · 예전 퀘스트 쪽지 호환
 * ============================================================================
 * Edge Function 이름: send-quest-push
 *
 * 앱에서 편지를 남기면 앱이 이 함수를 부릅니다.
 *   1) 요청자의 로그인 JWT 를 확인하고,
 *   2) 요청자가 그 house_id 의 가족인지 확인한 뒤,
 *   3) house_notices 의 그 편지(pup_line)에서 받는 사람(targets)과 내용을 읽어
 *      제목 `[찾아줘 💌] To. 엄마` · 내용 `From. 지선 · 저녁 7시에 다 같이 먹어요`
 *      알림 문구를 만들고,
 *   4) 받는 가족 폰의 push_tokens 토큰으로만 FCM 에 보냅니다 (쓴 사람 폰은 빼고).
 *
 * 요청 (POST, Authorization: Bearer <사용자 access token>)
 *   편지 (2026-12-08~)
 *   { house_id: uuid, kind: "pup_line",
 *     target_user_ids?: uuid[] | "all",   // 앱이 보낸 참고값 — 실제 대상은 편지의 targets 를 씁니다
 *     notice_at?: string,                 // 어느 편지인지(at). 없으면 마지막 편지
 *     from_name?: string, text?: string,  // 편지를 못 읽는 경우의 대비값
 *     dryRun?: boolean }
 *
 *   예전 퀘스트 쪽지 (호환)
 *   { house_id: uuid, role_user_id?: uuid | "all", target_user_id?: uuid | null, dryRun?: boolean }
 *
 * 응답
 *   { ok: true, sent: n, failed: n, removed: n, title, body }
 *   { ok: true, sent: 0, skipped: "no_tokens" | "no_lines" | "no_letter" | "self" }
 *   dryRun: { ok: true, dryRun: true, auth: "ok"|"failed", recipients: n, title, body }
 *
 * 준비물
 *   supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat findme-b42f7-firebase-adminsdk-….json)"
 *   supabase functions deploy send-quest-push
 *
 * 보안
 *   · 서비스 계정 비공개 키는 오직 이 함수의 시크릿에만 있습니다. 저장소·앱에는 없습니다.
 *   · 함수는 로그인한 그 집 가족만 부를 수 있고, 다른 집 토큰은 읽지 않습니다.
 *   · 편지 알림은 **그 편지를 쓴 사람**만 부를 수 있습니다.
 *   · FCM 이 "없는 토큰(UNREGISTERED)" 이라고 하면 그 토큰 줄을 지웁니다.
 * ============================================================================
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { accessToken, readServiceAccount, sendOne, type ServiceAccount } from "./fcm.ts";

const MAX_TOKENS = 200;
const MAX_BODY = 120;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Line = {
  kind?: string;
  role?: string | null;
  by?: string | null;
  by_name?: string | null;
  item_id?: string | null;
  name?: string | null;
  text?: string | null;
  done?: boolean;
  at?: string | null;
  targets?: string[] | "all" | null;
  target_names?: string[] | null;
};

type Req = {
  house_id?: string;
  /* 💌 편지 */
  kind?: string;
  target_user_ids?: string[] | "all";
  notice_at?: string;
  from_name?: string;
  text?: string;
  /* 예전 퀘스트 쪽지 */
  role_user_id?: string;
  target_user_id?: string | null;
  dryRun?: boolean;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function clip(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function uuidList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v || "").trim()).filter(Boolean) : [];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST 요청만 받습니다." }, 405);

  // 1) 로그인 확인
  const authHeader = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authHeader)) {
    return json({ error: "로그인이 필요합니다." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !anonKey) {
    return json({ error: "Supabase 환경 변수를 읽지 못했습니다." }, 500);
  }

  let meId = "";
  const asUser = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const { data, error } = await asUser.auth.getUser();
    if (error || !data?.user) return json({ error: "로그인 세션이 유효하지 않습니다." }, 401);
    meId = data.user.id;
  } catch (_e) {
    return json({ error: "로그인 확인 중 문제가 생겼습니다." }, 401);
  }

  // 2) 요청 본문
  let body: Req;
  try {
    body = await req.json();
  } catch (_e) {
    return json({ error: "요청 형식이 올바르지 않습니다." }, 400);
  }
  const houseId = String(body.house_id || "").trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(houseId)) {
    return json({ error: "house_id 가 올바르지 않습니다." }, 400);
  }
  /* 편지 요청인가 — kind 가 pup_line 이거나 target_user_ids 가 배열/문자열로 왔을 때 */
  const isLetter = body.kind === "pup_line" || body.target_user_ids !== undefined;

  // 3) 이 집의 가족인지
  const mem = await asUser
    .from("house_members")
    .select("user_id, display_name")
    .eq("house_id", houseId);
  if (mem.error) {
    console.error("house_members 조회 실패", mem.error.message);
    return json({ error: "가족 정보를 읽지 못했습니다." }, 500);
  }
  const rows = (mem.data || []) as { user_id: string; display_name: string | null }[];
  const meRow = rows.find((m) => m.user_id === meId);
  if (!meRow) {
    return json({ error: "이 집의 가족만 알림을 보낼 수 있습니다." }, 403);
  }
  const memberIds = new Set(rows.map((m) => m.user_id));

  let recipientIds: string[] = [];
  let title = "";
  let bodyText = "";
  let data: Record<string, string> = { type: "letter", house_id: houseId };

  if (isLetter) {
    // 4-A) 💌 편지 — house_notices 의 pup_line 한 줄이 기준
    const nr = await asUser
      .from("house_notices")
      .select("lines")
      .eq("house_id", houseId)
      .maybeSingle();
    if (nr.error) {
      console.error("house_notices 조회 실패", nr.error.message);
      return json({ error: "편지를 읽지 못했습니다." }, 500);
    }
    const lines = ((nr.data?.lines as Line[]) || []).filter(Boolean);
    const letters = lines.filter((l) => l.kind === "pup_line" && String(l.text || "").trim());
    const wantAt = clip(body.notice_at, 40);
    const line = (wantAt ? letters.find((l) => String(l.at || "") === wantAt) : undefined) ||
      letters[letters.length - 1];
    if (!line) {
      return json({ ok: true, sent: 0, skipped: "no_letter" });
    }
    /* 편지를 쓴 사람만 그 편지의 알림을 보낼 수 있습니다 */
    if (String(line.by || "") !== meId) {
      return json({ error: "이 편지를 쓴 사람만 알림을 보낼 수 있습니다." }, 403);
    }
    const toAll = !line.targets || line.targets === "all" ||
      (Array.isArray(line.targets) && line.targets.length === 0);
    const wanted = toAll
      ? rows.map((m) => m.user_id)
      : uuidList(line.targets);
    recipientIds = wanted.filter((id) => memberIds.has(id) && id !== meId);

    const names = Array.isArray(line.target_names) ? line.target_names.map((n) => clip(n, 20)).filter(Boolean) : [];
    const toName = toAll
      ? "우리가족"
      : names.length
        ? (names.length <= 2 ? names.join(", ") : `${names[0]} 외 ${names.length - 1}명`)
        : "가족";
    const fromName = clip(line.by_name, 20) || clip(body.from_name, 20) || clip(meRow.display_name, 20) || "가족";
    const text = clip(line.text, MAX_BODY);
    title = `[찾아줘 💌] To. ${toName}`;
    bodyText = `From. ${fromName}${text ? ` · ${text}` : ""}`;
    data = { type: "letter", house_id: houseId, to: toAll ? "all" : "pick" };
  } else {
    // 4-B) 예전 퀘스트 쪽지 (호환)
    const roleRaw = String(body.role_user_id || "").trim();
    const targetRaw = String(body.target_user_id || "").trim();
    const toAll = !targetRaw || targetRaw === "all";
    const contentKey = roleRaw || (toAll ? "all" : targetRaw);
    if (!toAll && !uuid.test(targetRaw)) {
      return json({ error: "target_user_id 가 올바르지 않습니다." }, 400);
    }
    const targetRow = toAll ? null : rows.find((m) => m.user_id === targetRaw);
    if (!toAll && !targetRow) {
      return json({ error: "받는 사람이 이 집 가족이 아닙니다." }, 403);
    }
    recipientIds = toAll
      ? rows.map((m) => m.user_id).filter((id) => id !== meId)
      : [targetRaw].filter((id) => id !== meId);

    const nr = await asUser
      .from("house_notices")
      .select("lines")
      .eq("house_id", houseId)
      .maybeSingle();
    if (nr.error) {
      console.error("house_notices 조회 실패", nr.error.message);
      return json({ error: "쪽지를 읽지 못했습니다." }, 500);
    }
    const lines = ((nr.data?.lines as Line[]) || []).filter(
      (l) => l && !l.kind && String(l.role || "all") === contentKey,
    );
    const contentLines = lines.filter((l) => l.item_id || String(l.text || "").trim());
    if (!contentLines.length) {
      return json({ ok: true, sent: 0, skipped: "no_lines" });
    }
    const first = contentLines.find((l) => !l.done) || contentLines[0];
    const name = clip(first.name, 30);
    const text = clip(first.text, MAX_BODY);
    const summary = name && text ? `${name} · ${text}` : (text || name);
    const toName = toAll ? "가족" : (clip(targetRow?.display_name, 20) || "가족");
    const fromName = clip(meRow.display_name, 20) || "가족";
    title = `💌 To. ${toName} (From. ${fromName})`;
    bodyText = summary || "새 쪽지가 도착했어요";
    data = { type: "quest", house_id: houseId, to: contentKey, role_user_id: contentKey };
  }

  if (!serviceKey) {
    console.error("SUPABASE_SERVICE_ROLE_KEY 가 없습니다");
    return json({ error: "서버 설정이 아직 완료되지 않았습니다." }, 500);
  }

  // 5) 받는 가족의 토큰 (요청자 폰에는 보내지 않습니다)
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const tr = recipientIds.length
    ? await admin
      .from("push_tokens")
      .select("token")
      .eq("house_id", houseId)
      .in("user_id", recipientIds)
      .limit(MAX_TOKENS)
    : { data: [] as { token: string }[], error: null };
  if (tr.error) {
    console.error("push_tokens 조회 실패", tr.error.message);
    return json({ error: "알림 토큰을 읽지 못했습니다." }, 500);
  }
  const tokens = Array.from(
    new Set(((tr.data || []) as { token: string }[]).map((r) => String(r.token || "")).filter(Boolean)),
  );

  // dryRun — 보내지 않고 인증·문구·받는 사람 수만 확인합니다.
  if (body.dryRun) {
    let authOk = false;
    try {
      await accessToken(readServiceAccount());
      authOk = true;
    } catch (e) {
      console.error("dryRun 준비 실패", (e as Error).message);
    }
    return json({
      ok: authOk,
      dryRun: true,
      auth: authOk ? "ok" : "failed",
      recipients: tokens.length,
      title,
      body: bodyText,
    });
  }

  if (!recipientIds.length) {
    return json({ ok: true, sent: 0, skipped: "self", title, body: bodyText });
  }

  if (!tokens.length) {
    return json({ ok: true, sent: 0, skipped: "no_tokens", title, body: bodyText });
  }

  // 6) FCM 발송
  let sa: ServiceAccount;
  let bearer: string;
  try {
    sa = readServiceAccount();
    bearer = await accessToken(sa);
  } catch (e) {
    console.error("FCM 인증 준비 실패", (e as Error).message);
    return json({ error: "알림 서버 인증이 준비되지 않았습니다." }, 500);
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id || "findme-b42f7"}/messages:send`;
  const results = await Promise.all(
    tokens.map((t) => sendOne(endpoint, bearer, t, title, bodyText, data)),
  );

  const stale = tokens.filter((_t, i) => results[i].stale);
  if (stale.length) {
    const del = await admin.from("push_tokens").delete().in("token", stale);
    if (del.error) console.error("오래된 토큰 정리 실패", del.error.message);
  }

  const sent = results.filter((r) => r.ok).length;
  return json({
    ok: true,
    sent,
    failed: results.length - sent,
    removed: stale.length,
    title,
    body: bodyText,
    ...(sent === 0 && results.length ? { sample: results[0].error } : {}),
  });
});
