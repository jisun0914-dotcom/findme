# 찾아줘 👀 — Supabase 준비 (서버)

이 문서는 **서버 한 곳(Supabase)** 을 준비하는 순서입니다. 화면에 적힌 이름 그대로 따라 하면 됩니다.
이미 만들어 둔 프로젝트를 씁니다.

| 항목 | 값 |
|---|---|
| 프로젝트 ref | `ppiidimdbncxfkdbivzc` |
| URL | `https://ppiidimdbncxfkdbivzc.supabase.co` |
| 앱에 넣은 키 | `sb_publishable_nsPJV5jKD7VDn88GHfkSwA_gKpJ3aBg` (publishable — 공개되어도 되는 키) |

> `service_role` (비밀) 키는 절대 `www/` 안에 넣지 않습니다. 앱은 publishable 키만 씁니다.
> 실제 보호는 `schema.sql` 이 만드는 **RLS(행 수준 보안)** 가 합니다.

---

## 1단계 — 표 만들기 (schema.sql 실행)

1. <https://supabase.com/dashboard/project/ppiidimdbncxfkdbivzc> 를 엽니다.
2. 왼쪽 메뉴에서 **SQL Editor** 를 누릅니다.
3. **+ New query** 를 누릅니다.
4. 이 폴더의 `schema.sql` 파일 내용 **전체**를 복사해 붙여 넣습니다.
5. 오른쪽 아래 **Run** (또는 `Ctrl` + `Enter`) 을 누릅니다.
6. `Success. No rows returned` 가 나오면 성공입니다.

이 파일이 만드는 것

| 이름 | 설명 |
|---|---|
| `houses` | 우리 집 (이름 · 초대 코드) |
| `house_members` | 함께 쓰는 가족 (이름 · 색) |
| `house_rooms` | 방 목록 (순서) |
| `findme_items` | 물건 (방 · 자세한 위치 · 사진 · 등록한 사람) |
| `findme-photos` | 사진 저장소(비공개 버킷) |
| `create_house` / `join_house_by_code` / `delete_my_account` | 앱이 부르는 함수 |

> 여러 번 실행해도 안전합니다. 실수로 두 번 눌러도 표가 두 개 생기지 않습니다.

### 1-1단계 — 엄마의 퀘스트 표 만들기 (`notices_migration.sql`, 2026-12-07 추가)

집 지도 아래 **엄마의 퀘스트**(마당의 말풍선)는 표가 하나 더 필요합니다. 위와 같은 **SQL Editor** 에서 `notices_migration.sql` 내용 **전체**를 붙여 넣고 **Run** 하세요.

| 이름 | 설명 |
|---|---|
| `house_notices` | 우리 집 퀘스트 한 벌 (`lines` jsonb: 줄마다 물건 `item_id` + 글) |

> 이것도 여러 번 실행해도 안전합니다. 실행하기 전에는 퀘스트가 **이 기기에만 저장**되고, 실행하면 가족과 함께 보고 새 퀘스트 알림(NEW)도 받습니다.
> `schema.sql` 을 먼저 실행한 프로젝트에서만 됩니다(집·가족 표를 참조합니다).

### 1-2단계 — 🔔 폰 알림 토큰 표 만들기 (`push_migration.sql`, 2026-12-07 추가)

안드로이드 설치 앱이 **폰 알림(FCM)** 을 받으려면 표가 하나 더 필요합니다. 같은 **SQL Editor** 에서 `push_migration.sql` 내용 **전체**를 붙여 넣고 **Run** 하세요.

| 이름 | 설명 |
|---|---|
| `push_tokens` | 폰 하나의 알림 토큰 한 줄 (`user_id` · `house_id` · `token` · `platform`) |

> 여러 번 실행해도 안전합니다. RLS 로 **내 토큰만** 읽고 쓰고 지울 수 있고, 남의 토큰은 앱에서 보이지 않습니다.
> `send-quest-push` 함수는 서버(service_role)로만 같은 집 가족의 토큰을 읽어 알림을 보냅니다.
> (2026-12-07 에 `notices_migration.sql` · `push_migration.sql` 두 파일 모두 이미 실행해 둔 상태입니다.)

## 2단계 — Google 로그인 켜기

1. 왼쪽 메뉴 **Authentication** → **Sign In / Providers** (또는 **Providers**)
2. 목록에서 **Google** 을 찾아 **Enable** 을 켭니다.
3. **Client ID** 와 **Client Secret** 을 넣습니다.
   - 이미 워티크(Worthique)에서 만든 Google OAuth 클라이언트가 있다면 **그 값을 그대로** 써도 됩니다.
   - 새로 만들려면 <https://console.cloud.google.com/apis/credentials> → **사용자 인증 정보 만들기** → **OAuth 클라이언트 ID** → 애플리케이션 유형 **웹 애플리케이션**
     - **승인된 리디렉션 URI** 에 아래 한 줄을 넣습니다 (찾아줘 프로젝트의 콜백 주소):
       ```
       https://ppiidimdbncxfkdbivzc.supabase.co/auth/v1/callback
       ```
     - 만들고 나면 나오는 **클라이언트 ID / 클라이언트 보안 비밀번호** 를 위 3번에 붙여 넣습니다.
4. **Save** 를 누릅니다.

## 3단계 — 돌아올 주소(Redirect URL) 등록

**Authentication** → **URL Configuration**

- **Site URL**
  ```
  https://jisun0914-dotcom.github.io/findme/
  ```
- **Redirect URLs** — 아래 세 줄을 **한 줄씩** 추가합니다.
  ```
  https://jisun0914-dotcom.github.io/findme/**
  http://localhost:5174/**
  kr.findme.app://login-callback
  ```
  세 번째 줄이 **안드로이드 앱에서 로그인하고 돌아오는 주소**입니다. 빠지면 앱에서 로그인 후 화면이 멈춥니다.

## 4단계 — AI 사진 인식 함수 올리기 (선택)

사진으로 물건 이름을 읽는 기능입니다. 없어도 앱의 나머지는 모두 동작합니다(직접 입력).

준비물: Node.js 20+, Supabase CLI

```bash
# 1) 한 번만: CLI 설치 & 로그인
npm install -g supabase
supabase login          # 브라우저가 열리면 로그인

# 2) 이 폴더(findme-app)에서
supabase link --project-ref ppiidimdbncxfkdbivzc

# 3) Gemini 키 넣기 (Google AI Studio > Get API key)
supabase secrets set GEMINI_API_KEY=여기에_발급받은_키

# 4) 함수 올리기
supabase functions deploy identify-findme-item
```

- 함수는 **로그인한 사용자만** 부를 수 있습니다(기본 JWT 검증).
- 사진은 앱에서 1024px JPEG 로 줄여서 보냅니다.
- 응답은 `{ ok, kind, guesses:[{ names, detail, room_id, room_name, confidence, reason }] }` 입니다.

### 4-1단계 — 💌 편지 알림 함수 올리기 (`send-quest-push`, 2026-12-07 추가 · 2026-12-08 편지로 복귀)

> 2026-12-07 에 편지·쪽지·우체통 UI 를 걷어 냈다가, 2026-12-08 지선님 요청으로
> **마당 강아지 편지쓰기(To. 우리가족 / To. 엄마 … · From. 나)** 로 다시 붙였습니다.
> 함수 이름은 그대로 `send-quest-push` 이고, 이제 `kind: "pup_line"` 편지를 보냅니다.
> 앱 코드를 새로 올렸다면 **이 함수도 다시 배포**해야 편지 알림이 갑니다.

받는 가족 폰으로만 알림을 보내는 함수입니다. 4단계와 같은 CLI 에서:

```bash
# 1) Firebase 서비스 계정 키를 시크릿으로 (키 파일은 저장소에 올리지 않습니다)
supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat findme-b42f7-firebase-adminsdk-….json)"

# 2) 함수 올리기
supabase functions deploy send-quest-push
```

- 앱은 로그인 후 알림 권한을 받고 FCM 토큰을 `push_tokens` 에 적습니다(안드로이드 설치 앱만).
- 편지를 보낼 때 앱이 `{ house_id, kind: "pup_line", target_user_ids, notice_at, from_name, text }` 로 이 함수를 부릅니다.
  서버는 `house_notices.lines` 의 그 편지(`targets`)를 기준으로 받는 사람을 정하고,
  **그 편지를 쓴 사람만** 이 함수를 부를 수 있습니다. 쓴 사람 폰에는 보내지 않습니다.
- 알림 모양: 제목 `[찾아줘 💌] To. 우리가족` (여럿이면 `To. 엄마, 유안` · `To. 엄마 외 2명`),
  본문 `From. 지선 · 저녁 7시에 다 같이 먹어요`.
- 앱이 켜져 있을 때 알림을 받으면 토스트로 보여 주고 편지를 새로 읽습니다. 앱이 꺼져 있어도 알림이 옵니다.
- 예전 `{ role_user_id, target_user_id }` 퀘스트 호출도 그대로 받습니다(호환).
- FCM 이 "없는 토큰"이라고 답하면 그 토큰 줄을 함수가 바로 지웁니다.
- (2026-12-07 에 시크릿 등록·함수 배포를 마쳤고, 임시 가족으로 호출·인증·발송 경로까지 확인했습니다.
  2026-12-08 편지 버전은 **코드만 준비**했고, Supabase 액세스 토큰이 없어 아직 배포하지 못했습니다.)

## 5단계 — 실시간 반영 확인 (보통 자동)

`schema.sql` 이 `findme_items` · `house_rooms` · `house_members` 를 Realtime 발행 목록에 넣습니다.

확인: **Database** → **Replication** → `supabase_realtime` 에 위 세 표가 보이면 됩니다.
(안 보이면 SQL Editor 에서 `schema.sql` 의 11번 부분만 다시 실행)

## 6단계 — 웹에서 먼저 확인

```bash
cd findme-app
npm install
npm run serve      # http://localhost:5174
```

1. **Google 계정으로 시작하기** → 로그인
2. **우리 집 만들기** → 내 이름 `지선`, 집 이름 `우리 집` → **우리 집 만들기**
3. 지도에서 방을 누르고 **＋ 물건 추가** → 이름 `여권`, 자세한 위치 `화장대 두 번째 서랍`
4. **우리 집 가족** 시트에서 초대 코드를 복사
5. (가족 폰 또는 시크릿 창에서 다른 Google 계정으로) 로그인 → **초대 코드로 들어가기** → 코드 입력
6. 두 화면에서 물건을 추가하면 **몇 초 안에** 서로에게 나타납니다

## 자주 막히는 곳

| 증상 | 원인 · 해결 |
|---|---|
| 로그인 후 흰 화면 | Redirect URLs 에 `http://localhost:5174/**` 가 있는지 확인 |
| `relation ... does not exist` | 1단계 schema.sql 을 아직 실행하지 않음 |
| `row-level security` 오류 | 그 집의 가족이 아님 — 초대 코드로 다시 들어오기 |
| 사진이 안 보임 | Storage 버킷 `findme-photos` 가 있는지, 로그인 상태인지 확인 |
| 안드로이드에서 로그인 후 멈춤 | `kr.findme.app://login-callback` 이 Redirect URLs 에 있는지 확인 |
| AI 인식이 “서버 설정이 아직” | `GEMINI_API_KEY` 시크릿과 함수 배포 상태 확인 |
