/**
 * 찾아줘 👀 — 앱 설정
 * ---------------------------------------------------------------
 * 지선님의 Supabase 프로젝트가 연결되어 있습니다.
 *
 *   SUPABASE_URL      : https://ppiidimdbncxfkdbivzc.supabase.co
 *   SUPABASE_PUBLISHABLE_KEY : sb_publishable_… (입력 완료)
 *
 * service_role(비밀) 키는 절대 여기에 넣지 마세요.
 * 앱은 publishable 키만 씁니다. 데이터 보호는 supabase/schema.sql 의 RLS 가 합니다.
 */
window.FINDME_CONFIG = {
  SUPABASE_URL: "https://ppiidimdbncxfkdbivzc.supabase.co",

  // publishable 키 (공개되어도 되는 키 · 실제 보호는 schema.sql 의 RLS)
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_nsPJV5jKD7VDn88GHfkSwA_gKpJ3aBg",

  // Storage 버킷 (schema.sql 이 만드는 이름과 같아야 합니다)
  STORAGE_BUCKET: "findme-photos",

  // AI 사진 인식 Edge Function (supabase/functions/identify-findme-item)
  AI_FUNCTION: "identify-findme-item",

  // 앱 정보
  APP_VERSION: "0.1.10",
  APP_ID: "kr.findme.app",

  // 안드로이드 구글 로그인 결과를 돌려받는 딥링크
  // Supabase > Authentication > URL Configuration 의 Redirect URLs 에도 같은 값을 넣습니다.
  NATIVE_REDIRECT_URL: "kr.findme.app://login-callback",

  // 약관·처리방침 (앱 안에 포함된 파일)
  PRIVACY_URL: "legal/privacy-policy.html",
  TERMS_URL: "legal/terms-of-service.html",

  // 웹에 게시된 주소 (안드로이드 앱에서는 브라우저로 엽니다)
  SITE_URL: "https://jisun0914-dotcom.github.io/findme/"
};
