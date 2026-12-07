/**
 * 찾아줘 👀 — Firebase Cloud Messaging (v1) 도우미
 * ============================================================================
 * send-quest-push Edge Function 이 쓰는 FCM 부분만 모았습니다.
 * 서비스 계정 시크릿 → Google OAuth2 액세스 토큰(RS256 JWT) → messages:send.
 *
 * 이 파일은 함수 폴더 안에 있어 배포할 때 함께 올라갑니다(비밀값은 시크릿에만).
 * ============================================================================
 */

export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
export const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const CHANNEL_ID = "findme_quest";   // AndroidManifest default_notification_channel_id 와 같아야 합니다
export const ACCENT = "#EE6B4D";

export type ServiceAccount = {
  project_id?: string;
  client_email: string;
  private_key: string;
  private_key_id?: string;
  token_uri?: string;
};

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlJson(value: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

/** FIREBASE_SERVICE_ACCOUNT_JSON — JSON 문자열, 또는 통째로 base64 로 넣은 값도 읽습니다. */
export function readServiceAccount(raw?: string): ServiceAccount {
  const value = (raw ?? Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") ?? "").trim();
  if (!value) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON 시크릿이 없습니다.");
  let text = value;
  if (!text.startsWith("{")) {
    try {
      text = new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
    } catch (_e) { /* JSON 그대로 다시 시도 */ }
  }
  let sa: ServiceAccount;
  try {
    sa = JSON.parse(text) as ServiceAccount;
  } catch (_e) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON 을 JSON 으로 읽지 못했습니다.");
  }
  if (!sa.client_email || !sa.private_key) {
    throw new Error("서비스 계정 JSON 에 client_email · private_key 가 없습니다.");
  }
  sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  return sa;
}

/** 서비스 계정으로 Google OAuth2 액세스 토큰을 받습니다. */
export async function googleAccessToken(sa: ServiceAccount): Promise<string> {
  const tokenUri = sa.token_uri || DEFAULT_TOKEN_URI;
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlJson({ alg: "RS256", typ: "JWT", kid: sa.private_key_id });
  const claims = b64urlJson({
    iss: sa.client_email,
    scope: FCM_SCOPE,
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  });
  const unsigned = `${header}.${claims}`;

  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    // JWT 헤더의 alg 는 RS256 이지만, WebCrypto 이름은 RSASSA-PKCS1-v1_5 입니다.
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)),
  );

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${b64url(sig)}`,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Google OAuth 실패", res.status, detail.slice(0, 300));
    throw new Error("Google 인증에 실패했습니다.");
  }
  const data = await res.json() as { access_token?: string };
  if (!data.access_token) throw new Error("Google 액세스 토큰이 비어 있습니다.");
  return data.access_token;
}

/* 액세스 토큰은 1시간짜리라 함수가 살아 있는 동안 재사용합니다. */
let cached: { token: string; exp: number } | null = null;
export async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (cached && cached.exp > now + 60_000) return cached.token;
  const token = await googleAccessToken(sa);
  cached = { token, exp: now + 55 * 60_000 };
  return token;
}

export type SendResult = { ok: boolean; stale: boolean; error?: string };

export async function sendOne(
  endpoint: string,
  bearer: string,
  token: string,
  title: string,
  body: string,
  data: Record<string, string>,
): Promise<SendResult> {
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          android: {
            priority: "HIGH",
            notification: {
              channel_id: CHANNEL_ID,
              color: ACCENT,
              default_sound: true,
              default_vibrate_timings: true,
              notification_priority: "PRIORITY_HIGH",
            },
          },
          data,
        },
      }),
    });
    if (res.ok) return { ok: true, stale: false };

    const detail = await res.text().catch(() => "");
    let code = "";
    try {
      const parsed = JSON.parse(detail);
      code = String(parsed?.error?.details?.[0]?.errorCode || parsed?.error?.status || "");
    } catch (_e) { /* 본문이 JSON 이 아닐 수 있습니다 */ }
    const stale = code === "UNREGISTERED" || code === "NOT_FOUND" || res.status === 404;
    if (!stale) console.error("FCM 실패", res.status, code, detail.slice(0, 300));
    return { ok: false, stale, error: `${res.status} ${code || ""}`.trim() };
  } catch (e) {
    console.error("FCM 연결 실패", e);
    return { ok: false, stale: false, error: "network" };
  }
}
