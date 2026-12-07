# 찾아줘 👀 — 우리 집 물건 지도 (출시용 앱)

가족이 함께 쓰는 **우리 집 물건 지도** 앱입니다. 미니앱(`findme-miniapp/index.html`)에서 확정된 화면·그림을 그대로 옮기고,
**여러 사람이 실제로 함께 쓰도록** Supabase(로그인·데이터·사진·실시간)를 붙였습니다.

```
findme-app/
├── www/                     웹 앱 (이 폴더가 앱 화면 전부)
│   ├── index.html           로그인 · 우리 집 시작 · 지도 · 모든 시트
│   ├── styles.css           색·글꼴·컴포넌트 (미니앱 CSS + 출시 화면)
│   ├── config.js            ★ Supabase URL / publishable 키 (이미 입력됨)
│   ├── app.js               화면 로직 · Supabase 연동 · AI · 실시간
│   ├── fonts/Jua-Regular.ttf  집·제목 글꼴 (안드로이드에도 동봉)
│   ├── vendor/supabase.js   supabase-js v2 (CDN 없이 내장)
│   ├── legal/               개인정보처리방침 · 이용약관 · 계정 삭제 (앱 내 링크)
│   ├── manifest.webmanifest
│   └── icon-192.png
├── supabase/
│   ├── schema.sql           표 · RLS · Storage · RPC · Realtime  ★ 지선님이 SQL Editor 에 붙여 넣을 파일
│   ├── notices_migration.sql  퀘스트 표(house_notices) 마이그레이션
│   ├── push_migration.sql   🔔 알림 토큰 표(push_tokens) 마이그레이션
│   ├── README.md            서버 준비 6단계 (화면 이름 그대로)
│   └── functions/identify-findme-item/index.ts   Gemini 사진 인식
│       functions/send-quest-push/                🔔 퀘스트 알림 (FCM v1)
├── android/                 Capacitor 9 Android 프로젝트 (appId kr.findme.app, 앱 이름 찾아줘)
├── resources/               아이콘·스플래시 생성기 (generate-icons.py)
├── package.json · capacitor.config.json
├── WORKFLOW_TO_PASTE.yml    GitHub Actions 클라우드 빌드 (APK·AAB)
└── README.md                (이 문서)
```

## 1. 지금 되는 것

| 기능 | 상태 |
|---|---|
| Google 로그인 (웹 리디렉션 · 안드로이드 딥링크 `kr.findme.app://login-callback`) | 완료 |
| 우리 집 만들기 / 초대 코드로 들어가기 | 완료 — `create_house` / `join_house_by_code` RPC |
| 집 모양 지도 · 방별 물건 · 방 추가/이름/삭제(물건 옮기기) | 완료 |
| 물건 추가·수정·삭제 (사진 · 자세한 위치 · 같이 있는 물건) | 완료 |
| 등록한 사람 이름·색 구분, 가족 목록, 내 호칭·색 바꾸기 | 완료 |
| **퀘스트 칩 = 함께 쓰는 가족 명단** (호칭이 칩 이름) · 캐릭터(엄마·아빠·아들·딸) 이름 보고 자동 + 눌러서 바꾸기 | 완료 — `house_notices.lines` 의 `role_art` 한 줄로 가족끼리 동기화 (SQL 변경 없음) |
| 이름·방·위치 검색 (지도에 걸린 방 코랄 링 불빛) | 완료 |
| 비공개 사진 저장소 (우리 집 폴더만, 서명 URL 1시간) | 완료 |
| **가족 실시간 동기화** (Realtime) | 완료 — 코드 완료, Supabase 설정만 필요 |
| **AI 사진 인식** (Gemini 3.5 Flash Lite) — 물건 이름·자세한 위치·방 제안 | 완료 — 함수 배포 + GEMINI_API_KEY 만 필요 |
| 여러 우리 집 (본가·언니네 집) 전환 | 완료 |
| 계정 삭제 (앱 안에서 즉시) | 완료 — `delete_my_account()` |
| 푸시 알림 (🔔 퀘스트가 오면 폰 알림 — Firebase FCM) | 완료 — 앱 코드·함수 배포 완료, 새 AAB 빌드만 남음 |
| 사진 여러 장 / 즐겨찾기 | 다음 단계 |

## 2. 연결된 Supabase (2026-12-05)

| 항목 | 값 |
|---|---|
| 프로젝트 | `ppiidimdbncxfkdbivzc` |
| URL | `https://ppiidimdbncxfkdbivzc.supabase.co` (입력 완료) |
| 앱 키 | `sb_publishable_nsPJV5jKD7VDn88GHfkSwA_gKpJ3aBg` (입력 완료) |
| 설정 파일 | `www/config.js` |

**서버에서 아직 해야 할 일** — 자세한 순서는 `supabase/README.md`

1. SQL Editor 에서 **`supabase/schema.sql` 실행**  ← 이거 하나면 표·보안·사진·실시간이 다 생깁니다
2. Authentication → Providers → **Google 켜기**
3. Authentication → URL Configuration 의 Redirect URLs 에 3줄 추가
   (`https://jisun0914-dotcom.github.io/findme/**`, `http://localhost:5174/**`, `kr.findme.app://login-callback`)
4. (선택) AI: `supabase secrets set GEMINI_API_KEY=…` → `supabase functions deploy identify-findme-item`

## 3. 웹에서 확인

```bash
cd findme-app
npm install
npm run serve        # http://localhost:5174
```

- 키가 비어 있으면 앱이 **설정 안내 화면**을 보여 줍니다(오류 화면 아님).
- Google 로그인 → 우리 집 만들기 → 물건 추가 → 초대 코드로 두 번째 계정 참여 순서로 확인하세요.

## 4. 안드로이드 빌드

준비물: **JDK 21**, Android SDK (Android Studio 권장). Capacitor 9 / compileSdk 37 / minSdk 26.

```bash
cd findme-app
npm install
npx cap sync android          # www → android/app/src/main/assets/public
cd android
./gradlew assembleDebug       # 디버그 APK
./gradlew bundleRelease       # Play 업로드용 AAB
```

산출물
- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

### GitHub Actions 로 클라우드 빌드 (PC에 Android Studio 없이)

`WORKFLOW_TO_PASTE.yml` 파일 맨 위 주석의 2단계만 하면 됩니다.
Actions → **Build Android APK / AAB** → Run workflow → Artifacts 에서 `findme-debug-apk` / `findme-release-aab` 내려받기.

### 릴리스 서명

```bash
keytool -genkey -v -keystore findme-release.jks -alias findme \
  -keyalg RSA -keysize 2048 -validity 10000
```

`android/keystore.properties` (이 파일과 `.jks` 는 `.gitignore` 에 있습니다)

```properties
storeFile=../findme-release.jks
storePassword=********
keyAlias=findme
keyPassword=********
```

### 아이콘 · 스플래시

```bash
python3 resources/generate-icons.py
```

`resources/icon.png`(1024) · `icon-foreground.png` · `icon-background.png` · `splash.png` 를 만들고,
안드로이드 `mipmap-*` / `drawable*` 와 스토어 아이콘(`findme-store-docs/assets/`)까지 한 번에 갱신합니다.

## 5. 데이터 모델

```
houses (id, name, invite_code, created_by, created_at)
  └ house_members (house_id, user_id, display_name, color_index, joined_at)
  └ house_rooms   (id, house_id, name, sort_order)
  └ findme_items  (id, house_id, room_id, name, detail, photo_path,
                   created_by_user_id, created_by_name, created_by_color,
                   created_at, updated_at)
```

- **한 줄 = 물건 하나.** 같은 방·같은 자세한 위치·같은 사진이면 앱이 **한 카드로 묶어** 칩으로 보여 줍니다.
  (`findme_items` 를 그대로 두고 화면에서만 묶습니다 — 나중에 물건별 기능을 붙이기 쉽습니다.)
- **등록한 사람**: `created_by_user_id` 는 계정 연결(탈퇴하면 null), `created_by_name`·`created_by_color` 는 그대로 남습니다.
  그래서 가족이 탈퇴해도 “누가 적었는지”는 남습니다.
- **사진 경로**: `findme-photos/{house_id}/{uuid}.jpg`. Storage 정책이 첫 폴더를 우리 집 id 로 검사합니다.
- **RLS**: `findme_is_house_member(house_id)` 하나로 집·가족·방·물건·사진을 모두 통제합니다.
- **초대 코드**: `JIP-0000`, 겹치지 않게 자동 생성. 코드를 아는 사람만 그 집에 들어옵니다.

## 6. 보안 · 개인정보 메모

- 앱에는 **publishable 키만** 들어갑니다. 데이터 보호는 전부 서버 RLS 가 합니다.
- 사진은 **비공개 버킷**에 두고, 볼 때마다 1시간짜리 서명 URL 을 새로 받습니다.
- 사진 올리기 전 캔버스로 다시 그려 **촬영 위치(EXIF)를 지웁니다.**
- 위치 정보(GPS)는 **수집하지 않습니다.** 우리 집 지도는 그림입니다.
- 계정 삭제 시: 내 참여 정보 + 계정이 지워지고, **가족이 함께 쓰는 물건 기록은 남습니다**(등록한 사람 이름 유지).
- AI 인식은 로그인 사용자만 호출할 수 있고, 사진 1장 + 방 이름 목록 + 물건 이름 목록만 보냅니다.

## 7. 남은 체크리스트

- [x] `www/config.js` — URL · publishable 키 입력
- [ ] Supabase SQL Editor — `supabase/schema.sql` 실행
- [ ] Google Provider 켜기 + Redirect URLs 3줄
- [ ] (선택) `identify-findme-item` 함수 배포 + `GEMINI_API_KEY`
- [ ] `npx cap sync android` 후 실기기에서 로그인 → 우리 집 만들기 → 사진 등록 → 두 번째 계정 참여 → 실시간 확인
- [ ] GitHub Pages 에 `findme-store-docs/` 올리기 (약관·처리방침 주소)
- [ ] Play Console 업로드 (아이콘·배너·문구는 `findme-store-docs/`)
