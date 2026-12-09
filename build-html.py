#!/usr/bin/env python3
"""찾아줘 👀 — GitHub Pages 용 문서(랜딩·약관·개인정보·계정 삭제) 생성기

같은 내용을 두 곳에 씁니다.
  · findme-store-docs/*.html      → https://jisun0914-dotcom.github.io/findme/
  · findme-app/www/legal/*.html   → 앱 안에서 여는 사본
실행: python3 findme-store-docs/build-html.py
"""
import os

ROOT = "/workspace"
STORE = os.path.join(ROOT, "findme-store-docs")
APP_LEGAL = os.path.join(ROOT, "findme-app/www/legal")

CONTACT = "jisun0914@naver.com"
OPERATOR = "박지선 (개인 개발자)"
EFFECTIVE = "2026년 12월 5일"
VERSION = "v1.0"

EYE_SVG = """<svg viewBox="0 0 132 78" aria-hidden="true" class="eyes">
  <g><ellipse cx="40" cy="40" rx="24" ry="25" fill="#FFFCF6" stroke="#241E1B" stroke-width="3"/>
     <circle cx="40" cy="41" r="11" fill="#241E1B"/><circle cx="36.4" cy="36.8" r="3.6" fill="#FFFCF6"/></g>
  <g><ellipse cx="92" cy="40" rx="24" ry="25" fill="#FFFCF6" stroke="#241E1B" stroke-width="3"/>
     <circle cx="92" cy="41" r="11" fill="#241E1B"/><circle cx="88.4" cy="36.8" r="3.6" fill="#FFFCF6"/></g>
</svg>"""

CSS = """
:root{
  --bg:#FAF5EC; --bg2:#FFF7E9; --card:#FFFFFF;
  --ink:#241E1B; --sub:#6E5F53; --mute:#A2907F;
  --line:#F1E3CA; --line2:#E4D1AE;
  --coral:#EE6B4D; --coral-deep:#D24E30; --coral-soft:#FFE6DE;
  --sage:#3C8D73; --sage-soft:#E1F0E9;
  --butter:#FFF3D6; --butter-deep:#FFE6B3;
}
*{box-sizing:border-box}
body{margin:0;overflow-x:hidden;background:var(--bg);color:var(--ink);line-height:1.75;font-size:16px;
  font-family:"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",-apple-system,BlinkMacSystemFont,sans-serif;
  -webkit-text-size-adjust:100%}
a{color:var(--coral-deep)}
.top{background:var(--bg2);border-bottom:2px solid var(--ink)}
.top .inner{max-width:900px;margin:0 auto;padding:16px 20px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.badge{width:54px;height:44px;border-radius:14px;background:var(--butter);border:2px solid var(--ink);
  box-shadow:2px 2px 0 var(--ink);display:grid;place-items:center;flex:0 0 auto}
.badge .eyes{width:44px;height:26px}
.brand{font-weight:800;font-size:20px;letter-spacing:-.5px}
.brand small{display:block;font-weight:600;font-size:11px;color:var(--mute);letter-spacing:.02em}
.nav{margin-left:auto;display:flex;gap:14px;font-size:13px}
.nav a{color:var(--sub);text-decoration:none;font-weight:600}
.nav a.on{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.wrap{max-width:900px;margin:0 auto;padding:28px 20px 80px}
main{background:var(--card);border:1.5px solid var(--line);border-radius:22px;padding:30px 26px;
  box-shadow:0 4px 24px rgba(36,30,27,.05)}
.hero{text-align:center;padding:8px 0 26px}
.hero img.icon{width:112px;height:112px;border-radius:26px;box-shadow:0 6px 18px rgba(36,30,27,.12)}
.hero h1{margin:16px 0 6px;font-size:38px;letter-spacing:-1px}
.hero p{margin:0 auto;max-width:520px;color:var(--sub);font-size:15px;word-break:keep-all}
.pill{display:inline-block;margin-top:14px;background:var(--sage-soft);color:var(--sage);
  font-size:12px;font-weight:800;border-radius:999px;padding:6px 12px;letter-spacing:-.1px}
h2{font-size:20px;margin:34px 0 10px;padding-bottom:8px;border-bottom:1.5px solid var(--line)}
h3{font-size:16px;margin:24px 0 8px;color:var(--coral-deep)}
p,li{font-size:15.5px;color:#2C2521}
li{margin:5px 0}
ul,ol{padding-left:22px}
blockquote{margin:16px 0;padding:12px 16px;background:var(--bg2);border-left:4px solid var(--coral);border-radius:0 10px 10px 0}
blockquote p{margin:0;font-size:14.5px;color:var(--sub)}
table{width:100%;border-collapse:collapse;margin:14px 0 18px;font-size:14px;display:block;overflow-x:auto}
th,td{border:1px solid var(--line);padding:10px 12px;text-align:left;vertical-align:top}
th{background:var(--bg2);font-weight:700;white-space:nowrap}
tr:nth-child(even) td{background:#FEFCF8}
code{background:var(--bg2);padding:1px 5px;border-radius:5px;font-size:14px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(136px,1fr));gap:1px;background:var(--line);
  border:1px solid var(--line);border-radius:14px;overflow:hidden;margin:18px 0 6px}
.meta div{background:var(--card);padding:12px 14px;min-width:0}
.meta b{display:block;font-size:11px;color:var(--mute);letter-spacing:.04em;margin-bottom:2px}
.meta span{display:block;font-size:14px;font-weight:600;overflow-wrap:anywhere;word-break:break-word}
.meta div:last-child:nth-child(odd){grid-column:1 / -1}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:14px;margin:18px 0 4px}
.card{background:var(--bg2);border:1.5px solid var(--line);border-radius:18px;padding:16px 16px 14px}
.card .em{font-size:22px;line-height:1}
.card b{display:block;margin:8px 0 4px;font-size:15px}
.card p{margin:0;font-size:13px;color:var(--sub);line-height:1.6;word-break:keep-all}
.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:20px 0 4px}
.shots figure{margin:0;background:var(--bg2);border:1.5px solid var(--line);border-radius:20px;padding:10px}
.shots img{width:100%;border-radius:14px;display:block;border:1px solid var(--line)}
.shots figcaption{font-size:11.5px;color:var(--mute);text-align:center;margin-top:8px}
.btn{display:inline-flex;align-items:center;gap:8px;background:var(--coral);color:#fff;border:2px solid var(--ink);
  border-radius:14px;padding:13px 20px;font-weight:800;text-decoration:none;box-shadow:0 4px 0 var(--ink);font-size:15px}
.btn.ghost{background:var(--card);color:var(--ink)}
.btnrow{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px}
.foot{margin-top:26px;font-size:13px;color:var(--mute);text-align:center;line-height:1.9}
.foot a{color:var(--sub);text-decoration:none}
hr{border:0;border-top:1.5px solid var(--line);margin:30px 0}
@media (max-width:560px){
  main{padding:22px 16px;border-radius:16px}
  .hero h1{font-size:31px}
  .nav{width:100%;margin-left:0;justify-content:space-between;font-size:12px;gap:8px;flex-wrap:wrap}
}
"""


def page(title, body, active, root_prefix="", app_mode=False):
    on = ' class="on"' if active == 'home' else ''
    home_link = "" if app_mode else '<a href="%sindex.html"%s>소개</a>' % (root_prefix, on)
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="theme-color" content="#FAF5EC" />
<title>{title}</title>
<style>{CSS}</style>
</head>
<body>
<header class="top">
  <div class="inner">
    <div class="badge">{EYE_SVG}</div>
    <div class="brand">찾아줘<small>FIND ME · 우리 집 물건 지도</small></div>
    <nav class="nav">
      {home_link}
      <a href="{root_prefix}privacy-policy.html" class="{'on' if active == 'privacy' else ''}">개인정보처리방침</a>
      <a href="{root_prefix}terms-of-service.html" class="{'on' if active == 'terms' else ''}">이용약관</a>
      <a href="{root_prefix}account-deletion.html" class="{'on' if active == 'delete' else ''}">계정 삭제</a>
    </nav>
  </div>
</header>
<div class="wrap">
<main>
{body}
</main>
<footer class="foot">
  찾아줘 👀 · {OPERATOR} · <a href="mailto:{CONTACT}">{CONTACT}</a><br />
  <a href="{root_prefix}privacy-policy.html">개인정보처리방침</a> · <a href="{root_prefix}terms-of-service.html">이용약관</a> · <a href="{root_prefix}account-deletion.html">계정 삭제</a>
</footer>
</div>
</body>
</html>
"""


HOME = f"""


<div class="hero">
  <img class="icon" src="assets/app-icon-512.png" alt="찾아줘 앱 아이콘" />
  <h1>찾아줘</h1>
  <p>“엄마, 이거 어딨어?”<br /><b>우리 집 물건 지도</b>, 사진으로 등록하고 말로 찾아요.</p>
  <div class="pill">Google Play 출시 준비 중</div>
  <div class="btnrow">
    <a class="btn" href="#features">어떤 앱인가요</a>
    <a class="btn ghost" href="app/">웹에서 써보기</a>
    <a class="btn ghost" href="privacy-policy.html">개인정보처리방침</a>
  </div>
</div>

<h2 id="features">우리 집을 지도처럼</h2>
<p>여권, 차키, 충전기, 상비약. 집 안 어딘가에 두었는데 아무도 기억하지 못하는 물건들.
찾아줘는 <b>방마다 무엇을 어디에 두는지</b> 가족이 함께 적어 두는 앱입니다.
사진 한 장이면 등록이 끝나고, “내 여권 어디 있어?” 하고 물으면 어느 방, 몇 번째 칸인지 알려 줘요.</p>

<div class="cards">
  <div class="card"><div class="em">🏠</div><b>집 모양 지도</b>
    <p>우리 집을 그림으로 그렸어요. 방 칸마다 그 방에 있는 물건이 칩으로 모여 보입니다.</p></div>
  <div class="card"><div class="em">👨‍👩‍👧</div><b>가족이 함께</b>
    <p>초대 코드 하나로 가족이 같은 집을 봅니다. 누가 등록했는지 색으로 구분되고, 고치면 몇 초 안에 모두에게 반영돼요.</p></div>
  <div class="card"><div class="em">📷</div><b>사진으로 등록</b>
    <p>서랍을 열고 사진만 찍으면, AI가 물건 이름과 “장롱 위 서랍 두 번째 칸” 같은 자세한 위치를 읽어 채워 줍니다.</p></div>
  <div class="card"><div class="em">🎤</div><b>말로 찾기</b>
    <p>“내 여권 어디 있어?” 하고 물으면 어느 방인지 열어 주고, 목소리로 답해 줘요.</p></div>
  <div class="card"><div class="em">📍</div><b>자세한 위치</b>
    <p>몇 번째 칸, 어느 파우치 안인지까지 남겨요. 카톡으로 위치 카드 한 장 보내면 끝.</p></div>
  <div class="card"><div class="em">🐶</div><b>마당 멍멍이 한마디</b>
    <p>마당에 앉은 강아지 옆 말풍선에 짧은 한 줄. “냉장고에 딸기 있어 🍓”처럼 집에 있는 모두가 봐요.</p></div>
</div>

<h2 id="voice">말로 묻고, 귀로 답해요</h2>
<p>찾는 일은 손보다 입이 빠를 때가 많습니다. 마이크 하나로 <b>찾기·등록·옮기기</b>를 모두 해요.</p>
<ul>
  <li><b>“내 충전기 어디 있어?”</b> 하고 물으면, “안방 외 3곳에 있어요!” 하고 답해 줍니다.</li>
  <li><b>“유안방 책상에 보조배터리”</b> 라고 말하면 새 물건으로 그 자리에 저장해 둬요.</li>
  <li><b>“여권 거실 서랍으로 옮겼어”</b> 라고 하면 위치까지 바꿔 둡니다.</li>
  <li>이름이 여러 방에 있어도 방마다 모아 보여 주고, 이름이 걸린 칩은 코랄색으로 짚어 줘요.</li>
</ul>
<blockquote><p>손으로 등록하고, 말로 찾고, 말로 옮겨요. 마이크 하나면 충분해요.</p></blockquote>

<h2>화면 미리보기</h2>
<div class="shots">
  <figure><a href="assets/screenshots/01-house-map.png"><img src="assets/screenshots/01-house-map.png" alt="우리 집 물건 지도 화면" /></a><figcaption>우리 집 물건 지도</figcaption></figure>
  <figure><a href="assets/screenshots/02-photo-ai.png"><img src="assets/screenshots/02-photo-ai.png" alt="사진 AI 등록 화면" /></a><figcaption>사진 한 장이면 등록 끝</figcaption></figure>
  <figure><a href="assets/screenshots/03-voice.png"><img src="assets/screenshots/03-voice.png" alt="말로 찾기 화면" /></a><figcaption>말로 묻고, 귀로 답해요</figcaption></figure>
  <figure><a href="assets/screenshots/04-puppy-letter.png"><img src="assets/screenshots/04-puppy-letter.png" alt="마당 강아지 가족 편지 화면" /></a><figcaption>마당 강아지가 가족 소식을 전해요</figcaption></figure>
  <figure><a href="assets/screenshots/05-kakao-share.png"><img src="assets/screenshots/05-kakao-share.png" alt="카톡으로 위치 카드 공유 화면" /></a><figcaption>몇 번째 칸인지까지, 카톡 한 장</figcaption></figure>
  <figure><a href="assets/screenshots/06-room-tap.png"><img src="assets/screenshots/06-room-tap.png" alt="방을 눌러 바로 등록하는 화면" /></a><figcaption>방을 누르면 그 방으로 바로</figcaption></figure>
</div>

<h2>이용 안내</h2>
<ul>
  <li><b>로그인</b>은 Google 계정 하나로 합니다. 별도 비밀번호를 만들지 않습니다.</li>
  <li><b>무료</b>로 시작합니다. 출시 후 유료 기능이 생기면 미리 안내드립니다.</li>
  <li><b>계정 삭제</b>는 앱 안에서 바로 할 수 있습니다. → <a href="account-deletion.html">계정 삭제 안내</a></li>
  <li>문의: <a href="mailto:jisun0914@naver.com">jisun0914@naver.com</a></li>
</ul>

<blockquote><p>찾아줘는 가족이 직접 적어 둔 기록을 보여 주는 앱입니다. 물건의 위치를 자동으로 추적하거나, 집 안의 위치 정보를 수집하지 않습니다.</p></blockquote>

"""

PRIVACY = f"""
<h1 style="display:none">개인정보처리방침</h1>
<h2 style="border:0;padding:0;margin-top:0">개인정보처리방침</h2>
<p>찾아줘(이하 “서비스”)는 이용자의 개인정보를 소중하게 생각하며, 「개인정보 보호법」 등 관련 법령을 준수합니다.
이 방침은 서비스가 어떤 정보를 어떤 목적으로 받고, 얼마 동안 보관하며, 누구에게 처리를 맡기고,
이용자가 자신의 정보를 어떻게 확인·정정·삭제할 수 있는지 알려 드립니다.</p>

<div class="meta">
  <div><b>서비스명</b><span>찾아줘 (Find Me)</span></div>
  <div><b>개인정보처리자</b><span>{OPERATOR}</span></div>
  <div><b>시행일</b><span>{EFFECTIVE}</span></div>
  <div><b>방침 버전</b><span>{VERSION}</span></div>
  <div><b>문의</b><span>{CONTACT}</span></div>
</div>

<h2>1. 처리하는 개인정보 항목과 수집 방법</h2>
<h3>1.1 수집 항목</h3>
<table>
  <tr><th>구분</th><th>수집 항목</th><th>수집 시점·방법</th><th>필수 여부</th></tr>
  <tr><td>계정 정보</td><td>구글 계정 식별자, 이메일 주소, 이름(프로필 이름). 프로필 사진은 받지 않습니다.</td><td>Google 로그인 시 Google로부터 전달받음</td><td>필수</td></tr>
  <tr><td>우리 집 정보</td><td>우리 집 이름, 초대 코드, 가족에게 보이는 내 이름, 내 색(0~5번)</td><td>이용자가 앱에서 직접 입력</td><td>필수</td></tr>
  <tr><td>물건 기록</td><td>물건 이름, 방 이름, 자세한 위치(예: “화장대 두 번째 서랍”), 같이 있는 물건 이름, 등록한 사람 이름·색, 등록·수정 시각</td><td>이용자가 앱에서 직접 입력</td><td>선택</td></tr>
  <tr><td>사진</td><td>물건 사진(이용자가 찍거나 고른 사진)</td><td>기기 카메라 또는 앨범에서 선택하여 업로드</td><td>선택</td></tr>
  <tr><td>AI 인식 요청</td><td>업로드한 사진 1장, 우리 집 방 이름 목록, 우리 집 물건 이름 목록</td><td>이용자가 “사진으로 AI 자동 채우기”를 누를 때</td><td>선택</td></tr>
  <tr><td>기기·이용 기록</td><td>기기 종류·운영체제 버전·앱 버전, 접속 일시, 오류 기록, 계정 내부 식별자(자동 생성)</td><td>앱 실행 시 자동 생성</td><td>필수</td></tr>
  <tr><td>문의 정보</td><td>이메일 주소, 문의 내용</td><td>이용자가 문의할 때</td><td>선택</td></tr>
</table>

<h3>1.2 수집하지 않는 정보</h3>
<p>서비스는 다음 정보를 <b>수집하지 않습니다</b>.</p>
<ul>
  <li>주민등록번호, 여권번호, 운전면허번호 등 고유식별정보</li>
  <li><b>위치 정보</b>(GPS, 기지국, Wi-Fi 기반 위치) — 서비스는 기기의 위치를 읽지 않습니다</li>
  <li>연락처, 문자·통화 기록, 다른 앱의 사용 정보</li>
  <li>결제 카드 정보 — 서비스는 현재 유료 결제를 받지 않습니다</li>
</ul>

<h2>2. 개인정보의 처리 목적</h2>
<ul>
  <li>Google 로그인으로 본인을 확인하고 계정을 유지하기 위해</li>
  <li>우리 집(가족 그룹)을 만들고, 초대 코드로 가족을 연결하기 위해</li>
  <li>물건의 위치 기록과 사진을 저장하고 가족에게 보여 주기 위해</li>
  <li>AI 사진 인식으로 물건 이름과 자세한 위치 문장을 제안하기 위해</li>
  <li>오류를 확인하고 서비스를 안정적으로 운영하기 위해</li>
  <li>문의에 답하고, 법령상 의무를 이행하기 위해</li>
</ul>
<p>서비스는 위 목적과 무관하게 정보를 이용하지 않으며, <b>광고·마케팅 목적으로 개인정보를 판매하거나 제공하지 않습니다.</b></p>

<h2>3. 가족 공유 기능의 특성 (중요)</h2>
<blockquote><p>우리 집에 함께 들어온 가족은 <b>그 집의 모든 물건 기록과 사진</b>을 보고, 고치고, 지울 수 있습니다. 등록한 사람 이름과 색도 가족에게 표시됩니다.</p></blockquote>
<ul>
  <li>초대 코드를 아는 사람은 우리 집에 들어올 수 있습니다. 코드는 가족에게만 전달해 주세요.</li>
  <li>가족이 함께 쓰는 물건 기록은 특정 개인의 정보라기보다 우리 집의 공동 기록입니다. 한 사람이 계정을 지워도 그 기록은 가족에게 남습니다(등록한 사람 이름은 남고 계정 연결만 끊깁니다).</li>
  <li>사진에 다른 사람의 얼굴이나 개인적인 내용이 담기지 않도록 주의해 주세요. 가족 모두가 볼 수 있습니다.</li>
</ul>

<h2>4. AI 사진 인식과 사진의 처리</h2>
<ul>
  <li>이용자가 “사진으로 AI 자동 채우기”를 누르면, 앱이 사진을 1024px JPEG로 줄여 서버를 거쳐 <b>Google Gemini API</b>로 보내고, 사진 속 물건 이름과 위치 문장 후보를 받습니다.</li>
  <li>이때 사진과 함께 우리 집 <b>방 이름 목록</b>과 <b>물건 이름 목록</b>이 전달됩니다. 계정 이메일·이름 등 다른 개인정보는 전달하지 않습니다.</li>
  <li>AI가 만든 후보는 참고용이며, 저장 여부는 이용자가 직접 확인하고 결정합니다.</li>
  <li>사진 파일은 우리 집 전용 비공개 저장소에 보관되며, 같은 집 가족만 볼 수 있습니다.</li>
  <li>사진을 올리기 전에 앱이 사진을 다시 그려 저장하므로, 촬영 위치(EXIF) 등 원본 메타데이터는 남지 않습니다.</li>
</ul>

<h2>5. 보유 기간과 파기</h2>
<ul>
  <li>계정 정보, 우리 집 정보, 물건 기록, 사진은 <b>이용자가 계정을 삭제할 때까지</b> 보관합니다.</li>
  <li>이용자가 앱에서 <b>계정 삭제</b>를 하면 계정과 가족 참여 정보가 즉시 삭제됩니다. 가족이 함께 쓰는 물건 기록은 가족에게 남고, 등록한 사람의 계정 연결만 끊깁니다.</li>
  <li>이용자가 물건을 지우면 그 물건 기록과 사진 파일이 함께 삭제됩니다.</li>
  <li>법령에 따라 보관해야 하는 정보가 있는 경우 그 기간 동안 보관합니다(현재 해당 없음).</li>
  <li>전자적 파일은 복구할 수 없는 방법으로 삭제합니다.</li>
</ul>

<h2>6. 개인정보 처리의 위탁과 국외 이전</h2>
<table>
  <tr><th>받는 곳</th><th>위탁 업무</th><th>이전 항목</th><th>이전 국가·시기·방법</th></tr>
  <tr><td>Supabase, Inc.</td><td>데이터베이스·사진 저장, 로그인 인증</td><td>계정 식별자, 이메일, 우리 집·물건 기록, 사진</td><td>대한민국 서울 리전에 저장 · 서비스 이용 시점 · 네트워크 전송</td></tr>
  <tr><td>Google LLC (Google Sign-In)</td><td>로그인 인증</td><td>구글 계정 식별자, 이메일, 이름</td><td>미국 · 로그인 시점 · 네트워크 전송</td></tr>
  <tr><td>Google LLC (Gemini API)</td><td>사진 속 물건 인식</td><td>사진 1장, 방 이름 목록, 물건 이름 목록</td><td>미국 등 · AI 인식 요청 시점 · 네트워크 전송</td></tr>
</table>
<p>이용자는 국외 이전을 거부할 수 있습니다. 다만 로그인·저장·AI 인식은 서비스의 핵심 기능이므로, 거부하시면 서비스 이용이 어렵습니다.</p>

<h2>7. 이용자의 권리와 행사 방법</h2>
<ul>
  <li>이용자는 언제든지 자신의 정보를 <b>조회·정정</b>할 수 있습니다. (앱 → 우리 집 가족 → 내 이름·색 / 물건 수정)</li>
  <li>우리 집에서 나가거나 <b>계정을 삭제</b>할 수 있습니다. (앱 → 우리 집 가족 → 설정 · 계정 → 계정 삭제)</li>
  <li>앱을 쓰기 어려운 경우 <a href="mailto:{CONTACT}">{CONTACT}</a> 로 요청하시면 지체 없이 처리합니다.</li>
  <li>만 14세 미만 아동의 개인정보는 수집하지 않습니다.</li>
</ul>

<h2>8. 쿠키와 기기 저장소</h2>
<p>서비스는 광고 쿠키를 쓰지 않습니다. 로그인 상태 유지를 위해 기기의 저장소(웹의 localStorage, 안드로이드 앱의 WebView 저장소)에 로그인 토큰을 보관합니다. 앱에서 로그아웃하면 이 토큰이 지워집니다.</p>

<h2>9. 안전성 확보 조치</h2>
<ul>
  <li>모든 통신은 HTTPS로 암호화합니다.</li>
  <li>데이터베이스의 행 수준 보안(RLS)으로 <b>우리 집 가족만</b> 그 집의 기록에 접근할 수 있습니다.</li>
  <li>사진은 공개 주소가 없는 비공개 저장소에 두고, 짧은 유효 시간의 서명된 주소로만 보여 줍니다.</li>
  <li>관리용 비밀 키는 앱에 넣지 않으며, 앱에는 공개되어도 되는 키만 사용합니다.</li>
</ul>

<h2>10. 개인정보 보호 문의</h2>
<p>개인정보 처리에 관한 문의·불만·피해 구제는 아래로 연락해 주세요.</p>
<ul>
  <li>개인정보처리자: {OPERATOR}</li>
  <li>이메일: <a href="mailto:{CONTACT}">{CONTACT}</a></li>
  <li>개인정보 침해 신고: 개인정보침해신고센터(privacy.kisa.or.kr, 국번없이 118)</li>
</ul>

<h2>11. 방침의 변경</h2>
<p>이 방침이 바뀌면 시행 7일 전부터 앱 또는 이 페이지에서 알려 드립니다. 중요한 변경(수집 항목·이용 목적의 추가 등)은 30일 전에 알려 드립니다.</p>

<p style="margin-top:28px;color:var(--mute);font-size:13px">공고일 {EFFECTIVE} · 시행일 {EFFECTIVE}</p>
"""

TERMS = f"""
<h1 style="display:none">이용약관</h1>
<h2 style="border:0;padding:0;margin-top:0">이용약관</h2>
<p>찾아줘(이하 “서비스”)를 이용해 주셔서 감사합니다. 이 약관은 서비스와 이용자 사이의 권리와 의무를 정합니다.</p>

<div class="meta">
  <div><b>서비스명</b><span>찾아줘 (Find Me)</span></div>
  <div><b>운영자</b><span>{OPERATOR}</span></div>
  <div><b>시행일</b><span>{EFFECTIVE}</span></div>
  <div><b>문의</b><span>{CONTACT}</span></div>
</div>

<p>문의: <a href="mailto:{CONTACT}">{CONTACT}</a></p>

<h2>1. 서비스의 내용</h2>
<p>찾아줘는 가족이 집 안 물건의 위치를 함께 기록하고 찾는 앱입니다.</p>
<ul>
  <li>방별 물건 기록(이름·자세한 위치·사진)</li>
  <li>초대 코드로 가족을 연결하는 우리 집 공유</li>
  <li>이름·방·위치로 물건 찾기</li>
  <li>사진을 읽어 물건 이름과 위치 문장을 제안하는 AI 기능</li>
</ul>
<p>서비스는 현재 <b>무료</b>로 제공됩니다. 유료 기능이 생기면 가격과 조건을 미리 안내합니다.</p>

<h2>2. 계정</h2>
<ul>
  <li>이용자는 Google 계정으로 로그인합니다. 계정 관리(비밀번호 등)는 Google의 정책을 따릅니다.</li>
  <li>이용자는 자신의 계정으로 이루어지는 활동에 책임을 집니다.</li>
  <li>앱 안에서 언제든 로그아웃하거나 계정을 삭제할 수 있습니다.</li>
</ul>

<h2>3. 우리 집(가족 공유) 이용</h2>
<ul>
  <li>집을 만든 사람은 초대 코드를 가족에게 전달합니다. 코드를 아는 사람은 우리 집에 들어올 수 있습니다.</li>
  <li>우리 집에 함께 들어온 가족은 그 집의 모든 물건 기록과 사진을 <b>보고, 추가하고, 고치고, 지울 수 있습니다.</b></li>
  <li>초대 코드 관리 책임은 이용자에게 있습니다. 코드가 외부에 알려지면 다른 사람이 들어올 수 있으므로, 필요하면 새 집을 만들거나 가족에게 코드를 다시 전달해 주세요.</li>
  <li>다른 가족의 기록을 함부로 지우거나 바꾸지 않도록 주의해 주세요. 가족 간의 분쟁은 가족이 해결합니다.</li>
</ul>

<h2>4. 이용자가 올린 내용</h2>
<ul>
  <li>이용자가 올린 물건 기록과 사진의 권리는 이용자(또는 원래 권리자)에게 있습니다.</li>
  <li>이용자는 서비스가 그 내용을 저장하고 가족에게 보여 주는 데 필요한 범위에서 이용하는 것을 허락합니다.</li>
  <li>타인의 저작권·초상권·개인정보를 침해하는 내용을 올려서는 안 됩니다.</li>
</ul>

<h2>5. 금지 행위</h2>
<ul>
  <li>타인의 계정이나 우리 집에 허락 없이 접근하는 행위</li>
  <li>서비스를 역설계·변조하거나, 자동화된 방법으로 과도하게 요청하는 행위</li>
  <li>불법·음란·폭력적인 내용 또는 타인을 괴롭히는 내용을 올리는 행위</li>
  <li>서비스의 안정적 운영을 방해하는 행위</li>
</ul>

<h2>6. AI 기능에 대한 안내</h2>
<ul>
  <li>AI가 제안하는 물건 이름과 위치는 <b>참고용</b>입니다. 사진에서 읽은 내용을 바탕으로 만들며, 정확성을 보장하지 않습니다.</li>
  <li>저장 여부와 내용은 이용자가 직접 확인합니다.</li>
  <li>AI 기능을 쓰면 사진이 Google Gemini API로 전송됩니다. 자세한 내용은 <a href="privacy-policy.html">개인정보처리방침</a>을 봐 주세요.</li>
</ul>

<h2>7. 서비스의 변경과 중단</h2>
<ul>
  <li>서비스는 기능을 개선하기 위해 내용을 바꿀 수 있습니다. 중요한 변경은 미리 안내합니다.</li>
  <li>점검·장애·운영상 필요에 따라 서비스를 잠시 멈출 수 있습니다.</li>
  <li>서비스를 끝내는 경우, 최소 30일 전에 안내하고 이용자가 기록을 내려받을 수 있는 방법을 마련합니다.</li>
</ul>

<h2>8. 책임의 범위</h2>
<ul>
  <li>서비스는 이용자가 직접 적어 둔 기록을 보여 줍니다. 물건의 실제 위치를 보증하지 않습니다.</li>
  <li>천재지변, 통신 장애, 이용자의 기기 문제 등 서비스가 통제할 수 없는 이유로 생긴 손해에 대해서는 책임을 지지 않습니다.</li>
  <li>이용자 사이(가족 사이)의 분쟁은 당사자가 해결하며, 서비스는 법령이 정한 범위에서만 책임을 집니다.</li>
  <li>무료로 제공되는 서비스에 대해서는 관련 법령이 허용하는 범위에서 책임이 제한됩니다.</li>
</ul>

<h2>9. 계정 삭제와 이용 종료</h2>
<p>이용자는 언제든지 앱에서 계정을 삭제할 수 있습니다. 계정 삭제 시 처리되는 내용은 <a href="account-deletion.html">계정 삭제 안내</a>를 봐 주세요.</p>

<h2>10. 준거법과 분쟁 해결</h2>
<p>이 약관은 대한민국 법을 따릅니다. 서비스와 이용자 사이에 분쟁이 생기면 먼저 서로 성실히 협의하고, 협의가 어려우면 관련 법령이 정한 관할 법원에 제기합니다.</p>

<h2>11. 약관의 변경</h2>
<p>약관이 바뀌면 시행 7일 전부터 앱 또는 이 페이지에서 알려 드립니다. 변경된 약관에 동의하지 않으시면 서비스 이용을 그만둘 수 있습니다.</p>

<p style="margin-top:28px;color:var(--mute);font-size:13px">공고일 {EFFECTIVE} · 시행일 {EFFECTIVE}</p>
"""

DELETE = f"""
<h1 style="display:none">계정 삭제 안내</h1>
<h2 style="border:0;padding:0;margin-top:0">계정 삭제 안내</h2>
<p>찾아줘 계정과 내 기록을 지우는 방법을 안내합니다. <b>Google 로그인 계정</b>만 사용합니다.</p>

<h2>앱에서 바로 삭제하기</h2>
<ol>
  <li>앱을 열고 오른쪽 위 <b>우리 집</b> 알약(🏠)을 누릅니다.</li>
  <li><b>설정 · 계정</b>을 누릅니다.</li>
  <li>맨 아래 <b>계정 삭제</b>를 누릅니다.</li>
  <li>안내를 확인하고 <b>계정 삭제</b>를 한 번 더 누르면 즉시 처리됩니다.</li>
</ol>

<h2>지워지는 것</h2>
<ul>
  <li>내 Google 로그인 연결과 찾아줘 계정</li>
  <li>내가 만든 우리 집에서의 가족 참여 정보(내 이름·색)</li>
  <li>내가 마지막으로 남긴 계정 식별자 연결</li>
</ul>

<h2>남는 것</h2>
<div class="meta">
  <div><b>가족이 함께 쓰는 물건 기록</b><span>그대로 남습니다</span></div>
  <div><b>내가 등록한 물건의 ‘등록한 사람’ 이름</b><span>그대로 남습니다</span></div>
  <div><b>내가 올린 사진</b><span>우리 집 기록이라 남습니다</span></div>
</div>
<p>우리 집 물건 기록은 가족의 공동 기록이기 때문입니다. 계정 연결만 끊기고, 이름은 기록에 남아 누가 적었는지 가족이 알 수 있습니다.
내가 올린 물건과 사진까지 모두 지우고 싶다면, <b>계정을 삭제하기 전에</b> 앱에서 그 물건을 직접 지워 주세요. 물건을 지우면 사진 파일도 함께 삭제됩니다.</p>

<h2>내가 만든 집이라면</h2>
<p>내가 만든 우리 집에 다른 가족이 남아 있으면, 그 집과 기록은 가족에게 그대로 남습니다. 가족이 아무도 없으면 그 집의 기록은 더 이상 열 수 없습니다.</p>

<h2>이메일로 요청하기</h2>
<p>앱을 쓰기 어려운 경우 아래로 요청해 주세요. 본인 확인 후 <b>7일 이내</b>에 처리하고 결과를 알려 드립니다.</p>
<ul>
  <li>받는 곳: <a href="mailto:{CONTACT}?subject=%5B%EC%B0%BE%EC%95%84%EC%A4%98%5D%20%EA%B3%84%EC%A0%95%20%EC%82%AD%EC%A0%9C%20%EC%9A%94%EC%B2%AD">{CONTACT}</a></li>
  <li>제목: [찾아줘] 계정 삭제 요청</li>
  <li>내용: 로그인에 사용한 Google 이메일 주소</li>
</ul>

<h2>알아 두세요</h2>
<ul>
  <li>계정 삭제는 <b>되돌릴 수 없습니다.</b></li>
  <li>가족이 함께 쓰던 기록은 남으므로, 삭제 후에도 가족은 그 기록을 볼 수 있습니다.</li>
  <li>문의: <a href="mailto:{CONTACT}">{CONTACT}</a></li>
</ul>
"""

PAGES = [
    ("index.html", "찾아줘 👀 · 우리 집 물건 지도", HOME, "home"),
    ("privacy-policy.html", "개인정보처리방침 | 찾아줘", PRIVACY, "privacy"),
    ("terms-of-service.html", "이용약관 | 찾아줘", TERMS, "terms"),
    ("account-deletion.html", "계정 삭제 안내 | 찾아줘", DELETE, "delete"),
]


def main():
    os.makedirs(APP_LEGAL, exist_ok=True)
    for name, title, body, active in PAGES:
        html = page(title, body, active)
        with open(os.path.join(STORE, name), "w", encoding="utf-8") as f:
            f.write(html)
        print("  store:", name)
        if name != "index.html":
            legal = page(title, body, active, root_prefix="", app_mode=True)
            # 앱 안에서는 다른 문서로 가는 링크가 같은 폴더를 가리킵니다.
            with open(os.path.join(APP_LEGAL, name), "w", encoding="utf-8") as f:
                f.write(legal)
            print("  app  :", name)


if __name__ == "__main__":
    main()
