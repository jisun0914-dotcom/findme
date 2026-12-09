/**
 * 찾아줘 👀 — 사진으로 물건·자리 읽기 (Gemini)
 * ============================================================================
 * Edge Function 이름: identify-findme-item
 *
 * 앱에서 사진을 찍으면
 *   1) 앱이 사진을 1024px JPEG(품질 0.8)로 줄여 base64 로 보내고,
 *   2) 이 함수가 Supabase 로그인 JWT 를 확인한 뒤
 *   3) Gemini(gemini-3.5-flash-lite)에게 '열린 서랍·선반·옷장 사진'을 읽게 해
 *      물건 이름 후보와 상세 위치 문장을 돌려줍니다.
 *
 * 요청 (POST, Authorization: Bearer <사용자 access token>)
 *   { imageBase64: string, mimeType: string,
 *     rooms?: [{ id: string, name: string }],
 *     itemNames?: string[] }        // 우리 집에 이미 있는 물건 이름 (말투·용어 맞추기)
 *
 * 응답
 *   { ok: true, kind: "drawer"|"shelf"|"closet"|"fridge"|"desk"|"box"|"unknown",
 *     guesses: [{ names: string[], detail: string, room_id: string|null,
 *                 room_name: string|null, confidence: number, reason: string }] }
 *
 * 준비물
 *   supabase secrets set GEMINI_API_KEY=...     ← Google AI Studio 키
 *   supabase functions deploy identify-findme-item
 *
 * 원칙: 사진에서 읽을 수 없는 값은 만들지 않습니다. 방은 우리 집 방 목록 안에서만 고릅니다.
 * ============================================================================
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MODEL = "gemini-3.5-flash-lite";
const MAX_BASE64_CHARS = 8_000_000; // 약 6MB 이미지
const MAX_ROOMS = 20;
const MAX_ITEM_NAMES = 120;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPT = [
  "너는 가족 물건 찾기 앱 '찾아줘'의 사진 인식 도우미다.",
  "사용자가 집 안에서 찍은 사진 한 장이 주어진다. 서랍·선반·옷장·냉장고·수납장뿐 아니라 책상·타공판·테이블·파우치 안 등 어떤 공간이어도 된다.",
  "",
  "목표: 사진에 보이는 물건을 찾을 때 쓰는 이름과, 그 물건이 어디 있는지 알려 주는 '상세 위치' 한 문장을 만든다.",
  "",
  "규칙:",
  "- 물건 이름은 사진에서 실제로 보이는 것만 적는다. 보이지 않는 물건을 상상해서 넣지 않는다.",
  "- 이름은 짧고 찾기 쉬운 한국어로 적는다. 예: '보조배터리', 'C타입 케이블', '이어폰 케이스', '여권', '다이어리', '엽서'.",
  "- [우리 집 물건 이름] 목록에 같은 물건이 있으면 그 표기를 그대로 쓴다.",
  "- 사진에 여러 물건이 흩어져 있거나 소품·문구·책·엽서 등이 함께 있어도, 가장 눈에 띄는 물건부터 반드시 1~3개 후보를 뽑는다.",
  "- 한 후보의 names 는 1~4개. 사진 한 장에 여러 물건이 있으면 가장 찾기 쉬운 것부터 적는다.",
  "- detail 은 '어디의 몇 번째 칸'까지 드러나는 한국어 한 문장(60자 이내)이다.",
  "  사진에 보이는 단서(서랍 위치, 옆에 있는 물건, 색, 바구니 등)를 근거로 쓴다.",
  "  예: 'TV장 아래 첫 번째 서랍 · 검은 파우치 안', '화장대 위 두 번째 서랍 · 파란 지퍼백 뒤쪽'.",
  "- 사진만으로 위치를 알 수 없으면 detail 은 빈 문자열로 둔다. 지어내지 않는다.",
  "- room 은 [우리 집 방 목록] 중 하나만 고른다. room_id 와 room_name 을 그대로 쓴다. 확실하지 않으면 둘 다 null.",
  "- kind 는 사진에 보이는 수납 형태다: drawer(서랍), shelf(선반), closet(옷장), fridge(냉장고), desk(책상), box(박스), unknown.",
  "- 후보는 최대 3개. 가장 그럴듯한 것부터 정렬한다. confidence 는 0~1.",
  "- reason 은 한국어 한 줄. 사진에서 무엇을 보고 그렇게 판단했는지 적는다.",
  "  예: '흰 서랍 안에 검은 파우치와 함께 케이블이 보임'",
  "- 사진이 집 안 물건과 전혀 무관할 때만(사람 얼굴·풍경·완전 백지 등) guesses 를 빈 배열로 돌려준다. 물건이 하나라도 보이면 반드시 1개 이상 후보를 적는다.",
].join("\n");

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: {
      type: "STRING",
      enum: ["drawer", "shelf", "closet", "fridge", "desk", "box", "unknown"],
    },
    guesses: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          names: { type: "ARRAY", items: { type: "STRING" } },
          detail: { type: "STRING" },
          room_id: { type: "STRING", nullable: true },
          room_name: { type: "STRING", nullable: true },
          confidence: { type: "NUMBER" },
          reason: { type: "STRING" },
        },
        required: ["names", "detail", "confidence", "reason"],
      },
    },
  },
  required: ["kind", "guesses"],
};

type Room = { id?: string; name?: string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function clip(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function clamp01(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function roomsToText(rows: Room[] | undefined): string {
  if (!Array.isArray(rows) || !rows.length) return "(방 목록 없음)";
  return rows
    .slice(0, MAX_ROOMS)
    .map((r) => `${clip(r.id, 60)} | ${clip(r.name, 20)}`)
    .join("\n");
}

function namesToText(names: string[] | undefined): string {
  if (!Array.isArray(names) || !names.length) return "(아직 없음)";
  return names.slice(0, MAX_ITEM_NAMES).map((n) => clip(n, 40)).filter(Boolean).join(", ");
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
  if (!supabaseUrl || !anonKey) {
    return json({ error: "Supabase 환경 변수를 읽지 못했습니다." }, 500);
  }

  try {
    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      return json({ error: "로그인 세션이 유효하지 않습니다. 다시 로그인해 주세요." }, 401);
    }
  } catch (_e) {
    return json({ error: "로그인 확인 중 문제가 생겼습니다." }, 401);
  }

  // 2) 요청 본문
  let body: { imageBase64?: string; mimeType?: string; rooms?: Room[]; itemNames?: string[] };
  try {
    body = await req.json();
  } catch (_e) {
    return json({ error: "요청 형식이 올바르지 않습니다." }, 400);
  }

  const imageBase64 = String(body.imageBase64 || "")
    .replace(/^data:image\/[\w.+-]+;base64,/i, "")
    .replace(/\s+/g, "");
  const mimeType = /^image\/(jpeg|jpg|png|webp)$/i.test(String(body.mimeType || ""))
    ? String(body.mimeType)
    : "image/jpeg";

  if (imageBase64.length < 200) return json({ error: "사진이 비어 있습니다." }, 400);
  if (imageBase64.length > MAX_BASE64_CHARS) {
    return json({ error: "사진이 너무 큽니다. 다시 줄여서 시도해 주세요." }, 413);
  }

  // 3) Gemini 키
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not set");
    return json({ error: "AI 인식 서버 설정이 아직 완료되지 않았습니다." }, 500);
  }

  // 4) Gemini 호출 — 구조화된 JSON 만 받습니다.
  const userPrompt = [
    "[우리 집 방 목록]  id | 이름",
    roomsToText(body.rooms),
    "",
    "[우리 집 물건 이름]",
    namesToText(body.itemNames),
    "",
    "이 사진을 읽고 위 형식의 JSON 으로만 답해 줘.",
  ].join("\n");

  let gemini: Response;
  try {
    gemini = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [
                { text: userPrompt },
                { inline_data: { mime_type: mimeType, data: imageBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048,
            response_mime_type: "application/json",
            response_schema: RESPONSE_SCHEMA,
          },
        }),
      },
    );
  } catch (e) {
    console.error("Gemini fetch failed", e);
    return json({ error: "AI 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }, 502);
  }

  if (gemini.status === 429) {
    return json({ error: "AI 인식 요청이 잠시 몰렸어요. 1분 뒤 다시 시도해 주세요." }, 429);
  }
  if (!gemini.ok) {
    const detail = await gemini.text().catch(() => "");
    console.error("Gemini error", gemini.status, detail.slice(0, 500));
    return json({ error: "AI가 사진을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요." }, 502);
  }

  // 5) 응답 정리
  const validRooms = Array.isArray(body.rooms) ? body.rooms.slice(0, MAX_ROOMS) : [];
  const roomById = new Map<string, string>();
  validRooms.forEach((r) => {
    if (r && r.id && r.name) roomById.set(String(r.id), clip(r.name, 20));
  });

  let parsed: { kind?: string; guesses?: unknown[] } = {};
  try {
    const payload = await gemini.json();
    const text = (payload?.candidates?.[0]?.content?.parts || [])
      .map((p: { text?: string }) => p?.text || "")
      .join("")
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/i, "")
      .trim();
    parsed = JSON.parse(text || "{}");
  } catch (e) {
    console.error("Gemini response parse failed", e);
    parsed = { kind: "unknown", guesses: [] };
  }

  const allowedKinds = ["drawer", "shelf", "closet", "fridge", "desk", "box", "unknown"];
  const kind = allowedKinds.includes(String(parsed.kind)) ? String(parsed.kind) : "unknown";

  const rawList = Array.isArray(parsed.guesses) ? parsed.guesses : [];
  const guesses = rawList
    .slice(0, 3)
    .map((raw) => {
      const g = (raw || {}) as Record<string, unknown>;
      const names = Array.isArray(g.names)
        ? (g.names as unknown[]).map((n) => clip(n, 40)).filter(Boolean).slice(0, 4)
        : [];
      // 방은 우리 집 방 목록 안에서만 인정합니다.
      const rid = g.room_id ? String(g.room_id) : "";
      const roomId = rid && roomById.has(rid) ? rid : null;
      let roomName = roomId ? roomById.get(roomId) || null : null;
      if (!roomId && g.room_name) {
        const wanted = clip(g.room_name, 20);
        for (const [id, name] of roomById.entries()) {
          if (name === wanted) {
            roomName = name;
            return {
              names,
              detail: clip(g.detail, 60),
              room_id: id,
              room_name: name,
              confidence: clamp01(g.confidence),
              reason: clip(g.reason, 140),
            };
          }
        }
        roomName = null;
      }
      return {
        names,
        detail: clip(g.detail, 60),
        room_id: roomId,
        room_name: roomName,
        confidence: clamp01(g.confidence),
        reason: clip(g.reason, 140),
      };
    })
    .filter((g) => g.names.length > 0);

  return json({ ok: true, kind, guesses }, 200);
});
