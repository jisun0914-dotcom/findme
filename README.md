# 찾아줘 👀 — 스토어 문서 · 이미지

GitHub Pages 로 올려 **약관·개인정보처리방침 주소**로 쓰고, Play Console 에 넣을 **이미지**를 모아 둔 폴더입니다.

| 파일 | 쓰는 곳 |
|---|---|
| `index.html` | 소개(랜딩) 페이지 → https://jisun0914-dotcom.github.io/findme/ |
| `privacy-policy.html` | 개인정보처리방침 (Play Console 에 이 주소를 넣습니다) |
| `terms-of-service.html` | 이용약관 |
| `account-deletion.html` | 계정 삭제 안내 (Play Console 데이터 삭제 요청 URL) |
| `assets/app-icon-512.png` | Play Console 앱 아이콘 (512×512) |
| `assets/app-icon-1024.png` | 아이콘 원본 (1024×1024) |
| `assets/feature-graphic-1024x500.png` | 기능 그래픽 (1024×500) |
| `assets/screenshots/01~04*.png` | 휴대전화 스크린샷 (1170×2532, 실제 앱 화면) |
| `google-play-listing.md` | 스토어 문구 · 데이터 보안 답변 · 등급 설문 |
| `build-html.py` | 위 HTML 3~4장 + 앱 안 `www/legal/` 사본을 만드는 스크립트 |
| `build-feature-graphic.py` | 실제 앱 화면을 캡처해 배너를 만드는 스크립트 |

## GitHub Pages 올리기

1. GitHub 저장소 `jisun0914-dotcom/findme` 를 만듭니다.
2. **이 폴더(`findme-store-docs/`)의 내용**을 저장소 최상위(`index.html` 이 루트에 오도록)에 올립니다.
   - `assets/` 폴더도 함께 올려야 아이콘·스크린샷이 보입니다.
3. 저장소 **Settings → Pages** → Source `Deploy from a branch` → Branch `main` / `(root)` → **Save**
4. 1~2분 뒤 아래 주소가 열립니다.
   - https://jisun0914-dotcom.github.io/findme/
   - https://jisun0914-dotcom.github.io/findme/privacy-policy.html
   - https://jisun0914-dotcom.github.io/findme/terms-of-service.html
   - https://jisun0914-dotcom.github.io/findme/account-deletion.html

> 앱 안에도 같은 문서가 `findme-app/www/legal/` 에 들어 있어, 인터넷이 없어도 설정 화면에서 열립니다.

## 다시 만들기

```bash
# 문서(HTML) — 문구를 고친 뒤
python3 findme-store-docs/build-html.py

# 아이콘 · 스플래시 (스토어 아이콘 포함)
python3 findme-app/resources/generate-icons.py

# 기능 그래픽 (실제 앱 화면 캡처)
python3 findme-store-docs/build-feature-graphic.py
```

## 문의

jisun0914@naver.com

## 이 저장소 구조

| 경로 | 내용 |
|---|---|
| `/` (루트) | 소개·약관·개인정보처리방침 HTML과 Play Console 이미지 → GitHub Pages 주소로 사용 |
| `app/` | 위 HTML 앱의 웹 버전(PWA). Supabase 프로젝트 `ppiidimdbncxfkdbivzc` 에 연결됨 |
| `findme-app/` | 안드로이드 앱 소스 (Capacitor · `www/` · `android/` · `supabase/functions/`) |

- 웹 앱: https://jisun0914-dotcom.github.io/findme/app/
- 개인정보처리방침: https://jisun0914-dotcom.github.io/findme/privacy-policy.html
- 계정 삭제: https://jisun0914-dotcom.github.io/findme/account-deletion.html

> 앱은 Supabase **publishable 키**만 씁니다. `service_role`(비밀) 키는 저장소에 넣지 않습니다.

> GitHub Pages 주소는 **대소문자를 구분**합니다. 저장소 이름을 소문자 `findme` 로 두면 위 주소가 그대로 열리고,
> 이름이 `Findme` 이면 주소도 `/Findme/` 처럼 대문자를 맞춰 써야 합니다.
