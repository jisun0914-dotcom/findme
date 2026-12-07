/**
 * 찾아줘 👀 — 앱 화면 로직
 * ----------------------------------------------------------------------------
 * · 로그인: Supabase Auth (Google OAuth, 웹 리디렉션 / 안드로이드 딥링크)
 * · 데이터: houses · house_members · house_rooms · findme_items  (RLS 로 우리 집만)
 * · 사진:   Supabase Storage 비공개 버킷 (findme-photos/{house_id}/{파일}.jpg)
 * · AI:     Edge Function identify-findme-item (Gemini 3.5 Flash Lite)
 *
 * 지도·방·가구 그림은 미니앱(index.html)에서 확정된 SVG 를 그대로 옮겼습니다.
 * ========================================================================== */
(function () {
  'use strict';

  var CFG = window.FINDME_CONFIG || {};
  var BUCKET = CFG.STORAGE_BUCKET || 'findme-photos';
  var MEMBER_COLORS = 6;

  var DEFAULT_ROOMS = [
    { name: '안방' },
    { name: '아이방' },
    { name: '거실' },
    { name: '주방' },
    { name: '현관' },
    { name: '화장실' },
    { name: '창고·베란다' },
    { name: '펜트리' }
  ];
  var QUICK = ['맨 위 칸', '왼쪽 안쪽', '오른쪽 앞줄', '파우치 안', '투명 박스', '뒤쪽'];

  /* ---------------------------------------------------------------- 도우미 */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); };
  var cleanName = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
  var initialOf = function (name) { var s = String(name || '').trim(); return s ? s.slice(0, 1) : '?'; };
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function markText(txt, raw) {
    txt = String(txt || '');
    if (!raw) return esc(txt);
    var low = txt.toLowerCase(), r = String(raw).toLowerCase(), out = '', idx = 0, pos;
    if (!r) return esc(txt);
    while ((pos = low.indexOf(r, idx)) >= 0) {
      out += esc(txt.slice(idx, pos)) + '<mark class="mk">' + esc(txt.slice(pos, pos + r.length)) + '</mark>';
      idx = pos + r.length;
    }
    return out + esc(txt.slice(idx));
  }
  function todayLabel() {
    var d = new Date();
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  /* ------------------------------------------------------------------ 상태 */
  var sb = null;
  var user = null;
  var houses = [];          // 내가 속한 우리 집들
  var house = null;         // 지금 보고 있는 집
  var members = [];         // house_members 행
  var rooms = [];           // house_rooms 행 (sort_order 순)
  var items = [];           // findme_items 행 (created_at 순)
  var me = null;            // 내 house_members 행
  var selected = '';        // 선택한 방 id
  var q = '', qRaw = '';
  var photoUrls = {};       // photo_path -> { url, exp }
  var realtimeChannel = null;
  var reloadTimer = null;
  var initialised = false;

  /* 받는 사람에게 남기는 쪽지 (house_notices) — 집 하나에 한 벌
     lines 배열 안 줄마다 role 에 받는 사람(user_id) 또는 'all'(가족 전체)을 적습니다. */
  var notices = { lines: [], updated_at: '', updated_by_name: '' };  // 지금 집의 쪽지
  var noticesReady = true;   // house_notices 표가 있는지 (없으면 이 기기에만 저장)
  var noticeChannel = null;
  var noticeTimer = null;
  var noticeOpen = false;    // 고치기 시트가 열려 있는지
  var noticeRows = [];       // 고치는 중인 줄 { role, at, item_id, name, text }
  var noticePickRow = -1;    // 물건을 고르는 중인 줄 번호
  var editorRole = 'all';    // 쪽지 쓰기 시트에서 지금 고른 받는 사람
  var editorDrafts = {};     // 시트에서 받는 사람을 바꿔도 쓰던 줄을 잃지 않게 잠시 맡아 둔다
  var ALL_KEY = 'all';       // 받는 사람 'To. 가족'
  var questRole = ALL_KEY;   // 지금 보고 있는 받는 사람 ('all' 또는 가족 user_id)

  /* 받는 사람 칩 = 'To. 가족' + '함께 쓰는 가족'(house_members) 명단 그대로.
     칩 이름은 멤버의 display_name(집에서 부르는 호칭)이고, 캐릭터는 이름으로 자동 매칭한 뒤
     원하는 사람만 엄마·아빠·아들·딸 네 얼굴 중에서 직접 고릅니다.
     고른 캐릭터는 house_notices.lines 의 { kind:'role_art', arts:{ user_id: art } } 한 줄로
     가족 폰에 함께 저장됩니다 (SQL 변경 없음). */
  var MEMBER_ARTS = [
    { id: 'mom',  name: '엄마' },
    { id: 'dad',  name: '아빠' },
    { id: 'son',  name: '아들' },
    { id: 'girl', name: '딸' }
  ];
  var roleArts = {};         // user_id → 고른 캐릭터
  var pickChar = false;      // 가족 목록에서 내 캐릭터를 고르는 중

  /* -------------------------------------------------------------- 네이티브 */
  function isNative() {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }
  function plugin(name) {
    try { return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null; }
    catch (e) { return null; }
  }
  function authRedirectUrl() {
    if (isNative()) return CFG.NATIVE_REDIRECT_URL || 'kr.findme.app://login-callback';
    var path = window.location.pathname.replace(/index\.html?$/i, '');
    return window.location.origin + path;
  }
  function errText(e) {
    if (!e) return '알 수 없는 문제가 생겼어요.';
    var m = e.message || e.error_description || e.msg || String(e);
    if (e.status === 0 || /Failed to fetch|NetworkError|Load failed/i.test(m)) {
      return '인터넷 연결을 확인해 주세요.';
    }
    return m;
  }

  /* ================================================================ 🔔 푸시 (FCM)
     안드로이드 설치 앱에서만 켭니다 (웹은 브라우저 알림을 쓰지 않아요).
     · 로그인 + 집 입장 → 알림 권한 → PushNotifications.register() → 받은 FCM 토큰을
       Supabase public.push_tokens 에 적습니다 (user_id · house_id · token).
     · 쪽지를 저장하면 Edge Function send-quest-push 가 받는 사람 폰에 알림을 보냅니다
       (To. 가족 → 작성자 말고 집안 모두 · To. 이름 → 그 사람만).
     · 앱이 켜져 있을 때 알림이 오면 토스트로 보여 주고 쪽지·물건을 새로 받습니다. */
  var PUSH_CHANNEL = 'findme_quest';
  var pushToken = '';        /* 이 기기의 FCM 토큰 */
  var pushStarted = false;   /* 리스너를 한 번만 붙이기 */
  var pushSaving = false;
  var pushListeners = [];

  function pushPlugin() {
    if (!isNative()) return null;
    var P = plugin('PushNotifications');
    return (P && P.addListener) ? P : null;
  }

  async function startPush() {
    var P = pushPlugin();
    if (!P || !sb || !user) return;
    if (pushStarted) { savePushToken(); return; }   /* 집을 바꾸면 토큰의 집만 다시 적습니다 */
    pushStarted = true;
    try {
      if (P.createChannel) {
        await P.createChannel({
          id: PUSH_CHANNEL, name: '찾아줘 알림', description: '받는 사람에게 오는 쪽지와 우리 집 소식',
          importance: 4, visibility: 1, vibration: true
        });
      }
      pushListeners.push(await P.addListener('registration', function (t) {
        var v = (t && t.value) || '';
        if (!v) return;
        pushToken = v;
        savePushToken();
      }));
      pushListeners.push(await P.addListener('registrationError', function (e) {
        console.warn('[findme] 푸시 등록 실패', (e && e.error) || e);
      }));
      pushListeners.push(await P.addListener('pushNotificationReceived', function (n) {
        onPushReceived(n);
      }));
      pushListeners.push(await P.addListener('pushNotificationActionPerformed', function (a) {
        onPushTapped(a);
      }));
      var perm = await P.checkPermissions();
      if (!perm || perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
        perm = await P.requestPermissions();
      }
      if (!perm || perm.receive !== 'granted') return;   /* 알림을 끈 분은 조용히 지나갑니다 */
      await P.register();
    } catch (e) {
      console.warn('[findme] 푸시 시작 실패', e && (e.message || e));
    }
  }

  async function savePushToken() {
    if (!pushToken || !sb || !house || !user || pushSaving) return;
    pushSaving = true;
    try {
      await sb.from('push_tokens').upsert({
        user_id: user.id,
        house_id: house.id,
        token: pushToken,
        platform: 'android',
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id,token' });
    } catch (e) {
      /* 표가 아직 없거나 잠깐 끊겨도 앱은 그대로 — 다음에 다시 적습니다 */
    } finally {
      pushSaving = false;
    }
  }

  async function clearPushToken() {
    if (!pushToken || !sb) return;
    try { await sb.from('push_tokens').delete().eq('token', pushToken); } catch (e) {}
  }

  function pushTextOf(n) {
    var t = (n && (n.title || (n.notification && n.notification.title))) || '';
    var b = (n && (n.body || (n.notification && n.notification.body))) || '';
    return b || t;
  }

  function onPushReceived(n) {
    var msg = pushTextOf(n);
    if (msg) showToast(msg);
    if (!house) return;
    loadNotices({ quiet: true });     /* 새 쪽지 받기 */
    queueReload();                    /* 물건·가족 새로 받기 */
  }

  function onPushTapped(a) {
    var n = (a && a.notification) || {};
    var data = n.data || {};
    if (!house) return;
    loadNotices({ quiet: true });
    queueReload();
    if (data.type === 'quest') {
      var to = data.to || data.role_user_id;
      if (to) setQuestRole(to, { quiet: true });
      var bub = $('#noteBub');
      if (bub && bub.scrollIntoView) bub.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  /* 한 줄의 '내용' 지문 — 완료 체크만 바뀐 것은 알림을 보내지 않습니다 */
  function questSign(l) {
    return [l.item_id || '', l.name || '', String(l.text || '').replace(/\s+/g, ' ').trim()].join('|');
  }
  function notifyQuest(role, lines, before) {
    if (!sb || !house || !user || !noticesReady) return;
    var fresh = (lines || []).filter(function (l) {
      if (isMetaLine(l) || roleOfLine(l) !== role) return false;
      if (!l.item_id && !String(l.text || '').trim()) return false;
      return !before[questSign(l)];
    });
    if (!fresh.length) return;
    /* target_user_id — 있으면 그 사람 폰에만, 없으면(To. 가족) 같은 집 다른 가족 모두에게 */
    sb.functions.invoke('send-quest-push', {
      body: {
        house_id: house.id,
        role_user_id: role,
        target_user_id: role === ALL_KEY ? null : role
      }
    }).catch(function () { /* 알림은 없어도 저장은 됩니다 */ });
  }


  /* ================================================================ 데이터 */
  function dbErr(res, what) {
    if (res && res.error) {
      var e = res.error;
      var msg = e.message || String(e);
      if (/relation .* does not exist|PGRST205|schema cache/i.test(msg)) {
        msg = '서버 표가 아직 없어요. Supabase SQL Editor 에서 supabase/schema.sql 을 실행해 주세요.';
      } else if (/row-level security|permission denied|42501/i.test(msg)) {
        msg = '이 집에 접근할 권한이 없어요. 초대 코드를 다시 확인해 주세요.';
      }
      var err = new Error(msg);
      err.cause = e;
      throw err;
    }
    return res;
  }

  async function loadHouses() {
    var res = await sb
      .from('house_members')
      .select('house_id, display_name, color_index, joined_at, houses(id, name, invite_code, created_at)')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true });
    dbErr(res, 'houses');
    houses = (res.data || []).map(function (r) {
      var h = r.houses || {};
      return {
        id: h.id || r.house_id,
        name: h.name || '우리 집',
        invite_code: h.invite_code || '',
        display_name: r.display_name || '',
        color_index: typeof r.color_index === 'number' ? r.color_index : 0,
        joined_at: r.joined_at
      };
    }).filter(function (h) { return !!h.id; });
    return houses;
  }

  async function loadHouseData() {
    if (!house) return;
    var hid = house.id;
    var res = await Promise.all([
      sb.from('house_rooms').select('id, name, sort_order, created_at').eq('house_id', hid).order('sort_order', { ascending: true }),
      sb.from('findme_items').select('*').eq('house_id', hid).order('created_at', { ascending: true }),
      sb.from('house_members').select('user_id, display_name, color_index, joined_at').eq('house_id', hid).order('joined_at', { ascending: true })
    ]);
    res.forEach(function (r) { dbErr(r); });

    rooms = res[0].data || [];
    items = res[1].data || [];
    members = res[2].data || [];
    me = null;
    members.forEach(function (m) { if (m.user_id === user.id) me = m; });

    if (!rooms.length) {
      rooms = await createDefaultRooms(hid);
    }
    await refreshPhotoUrls();
    if ($('#roleChips')) applyRoleArts();    /* 새 가족이 들어오면 칩·캐릭터도 함께 새로 */
  }

  async function createDefaultRooms(hid) {
    var rows = DEFAULT_ROOMS.map(function (r, i) { return { house_id: hid, name: r.name, sort_order: i }; });
    var ins = await sb.from('house_rooms').insert(rows).select('id, name, sort_order, created_at');
    dbErr(ins);
    return ins.data || [];
  }

  async function refreshPhotoUrls() {
    var paths = [], seen = {};
    items.forEach(function (it) {
      var p = it.photo_path;
      if (!p || seen[p]) return;
      seen[p] = 1;
      var c = photoUrls[p];
      if (!c || c.exp < Date.now() + 60000) paths.push(p);
    });
    await Promise.all(paths.map(async function (p) {
      try {
        var r = await sb.storage.from(BUCKET).createSignedUrl(p, 3600);
        if (!r.error && r.data && r.data.signedUrl) {
          photoUrls[p] = { url: r.data.signedUrl, exp: Date.now() + 3300 * 1000 };
        }
      } catch (e) { /* 사진이 지워졌으면 그냥 빈 자리로 보여 줍니다 */ }
    }));
  }

  function photoUrl(path) {
    if (!path) return '';
    var c = photoUrls[path];
    return (c && c.url) || '';
  }

  async function openHouse(id) {
    var found = null;
    houses.forEach(function (h) { if (h.id === id) found = h; });
    house = found || houses[0];
    if (!house) { showOnboard(); return; }
    photoUrls = {};
    selected = '';
    q = ''; qRaw = '';
    resetNotices();
    try {
      await loadHouseData();
    } catch (e) {
      showLoadError(errText(e));
      rooms = []; items = []; members = []; me = null;
    }
    if (!selected || !roomById(selected)) {
      selected = items.length && roomById(items[0].room_id) ? items[0].room_id : (rooms[0] || {}).id || '';
    }
    $('#liveText').textContent = '가족 ' + Math.max(1, members.length) + '명과 함께';
    $('#hpName').textContent = house.name;
    renderHousePill();
    renderHouse();
    render();
    startRealtime();
    startNoticeWatch();
    startPush();      /* 🔔 안드로이드 앱: 알림 권한 → FCM 토큰을 우리 집에 적기 (웹은 지나갑니다) */
  }

  /* ------------------------------------------------------- 실시간 (가족 동기화) */
  function startRealtime() {
    if (!sb || !house) return;
    stopRealtime();
    try {
      realtimeChannel = sb
        .channel('findme-house-' + house.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'findme_items', filter: 'house_id=eq.' + house.id }, function () { queueReload(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'house_rooms', filter: 'house_id=eq.' + house.id }, function () { queueReload(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'house_members', filter: 'house_id=eq.' + house.id }, function () { queueReload(); })   /* 가족이 새로 들어오면 칩도 새로 */
        .on('postgres_changes', { event: '*', schema: 'public', table: 'house_members', filter: 'house_id=eq.' + house.id }, function () { queueReload(); })
        .subscribe(function (status) {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            // 실시간이 막혀도 앱은 계속 동작합니다. 다른 가족의 변경은 새로 고칠 때 반영돼요.
          }
        });
    } catch (e) { /* Realtime 미설정이어도 저장·조회는 정상 동작 */ }
  }
  function stopRealtime() {
    if (realtimeChannel && sb) { try { sb.removeChannel(realtimeChannel); } catch (e) {} }
    realtimeChannel = null;
  }
  function queueReload() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async function () {
      if (!house) return;
      try {
        await loadHouseData();
        if (!roomById(selected)) selected = (rooms[0] || {}).id || '';
        $('#liveText').textContent = '가족 ' + Math.max(1, members.length) + '명과 함께';
        renderHouse();
        render();
        if (detailOpen) {
          var st = detailState;
          if (st && findItem(st.itemId)) renderDetail(); else closeDetail(true);
        }
      } catch (e) { /* 조용히 넘어가고 다음 변경에서 다시 시도 */ }
    }, 350);
  }

  /* --------------------------------------------------------- 방 · 물건 도우미 */
  function roomById(id) {
    for (var i = 0; i < rooms.length; i++) if (rooms[i].id === id) return rooms[i];
    return null;
  }
  function roomName(id) { var r = roomById(id); return r ? r.name : '기타'; }
  function memberColor(name) {
    for (var i = 0; i < members.length; i++) {
      if (cleanName(members[i].display_name) === cleanName(name)) {
        var c = members[i].color_index;
        return (typeof c === 'number' && c >= 0 && c < MEMBER_COLORS) ? c : i % MEMBER_COLORS;
      }
    }
    return -1;
  }
  function mcOfColor(c) { return (typeof c === 'number' && c >= 0) ? 'mc' + (c % MEMBER_COLORS) : ''; }
  function nextColorIndex() {
    var used = {};
    members.forEach(function (m) { used[m.color_index] = 1; });
    for (var i = 0; i < MEMBER_COLORS; i++) if (!used[i]) return i;
    return members.length % MEMBER_COLORS;
  }
  function byNameOf(it) {
    var n = cleanName(it && it.created_by_name);
    return n || '가족';
  }
  function byColorOf(it) {
    if (it && typeof it.created_by_color === 'number' && it.created_by_color >= 0) return it.created_by_color;
    var c = memberColor(byNameOf(it));
    return c < 0 ? 0 : c;
  }

  /* 같은 자리(방 + 상세 위치 + 사진)의 키 — 자세한 위치 시트를 여는 데 씁니다. */
  function keyOf(it) {
    return [it.room_id, norm(it.detail || ''), it.photo_path || ''].join('|');
  }
  function roomIndex(id) {
    for (var i = 0; i < rooms.length; i++) if (rooms[i].id === id) return i;
    return 999;
  }
  function byCreated(a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); }

  /* 같은 자리에 든 물건을 묶습니다(자세한 위치 시트용). */
  function groupItems(list) {
    var map = {}, out = [];
    (list || []).forEach(function (it) {
      var key = keyOf(it);
      if (!map[key]) {
        map[key] = {
          key: key,
          room_id: it.room_id,
          detail: it.detail || '',
          photo_path: it.photo_path || '',
          t: it.created_at,
          items: []
        };
        out.push(map[key]);
      }
      map[key].items.push(it);
    });
    out.sort(function (a, b) { return String(a.t || '').localeCompare(String(b.t || '')); });
    return out;
  }
  function allGroups() { return groupItems(items); }
  function groupByIds(ids) {
    var set = {};
    ids.forEach(function (id) { set[id] = 1; });
    return groupItems(items.filter(function (it) { return set[it.id]; }));
  }
  function findItem(id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }
  function itemsInRoom(roomId) {
    return items.filter(function (it) { return it.room_id === roomId; });
  }
  function counts() {
    var map = {};
    rooms.forEach(function (r) { map[r.id] = 0; });
    items.forEach(function (it) { map[it.room_id] = (map[it.room_id] || 0) + 1; });
    return { map: map };
  }
  function itemMatches(it, query) {
    if (!query) return true;
    var hay = [it.name, roomName(it.room_id), it.detail].map(norm).join('|');
    return hay.indexOf(query) >= 0;
  }

  /* ------------------------------------------------------------- 사진 업로드 */
  function compressImage(file, maxSide, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var s = Math.min(1, maxSide / Math.max(w, h));
        w = Math.max(1, Math.round(w * s));
        h = Math.max(1, Math.round(h * s));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        // 캔버스로 다시 그리면서 촬영 위치(EXIF) 등 원본 메타데이터가 사라집니다.
        cb(c.toDataURL('image/jpeg', 0.8));
      } catch (e) { cb(null); }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  async function uploadPhoto(dataUrl) {
    var blob = null;
    try {
      var resp = await fetch(dataUrl);
      blob = await resp.blob();
    } catch (e) {
      // fetch(data:) 가 막히는 웹뷰 대비
      var bin = atob(String(dataUrl).split(',')[1] || '');
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      blob = new Blob([arr], { type: 'image/jpeg' });
    }
    var path = house.id + '/' + uid() + '.jpg';
    var up = await sb.storage.from(BUCKET).upload(path, blob, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: false
    });
    if (up && up.error) throw new Error('사진을 올리지 못했어요. ' + (up.error.message || ''));
    photoUrls[path] = { url: dataUrl, exp: Date.now() + 3300 * 1000 };
    return path;
  }

  async function deletePhoto(path) {
    if (!path) return;
    try { await sb.storage.from(BUCKET).remove([path]); } catch (e) {}
    delete photoUrls[path];
  }

  /* ------------------------------------------------------------------- 인증 */
  async function init() {
    if (initialised) return;
    initialised = true;

    if (!CFG.SUPABASE_URL || !CFG.SUPABASE_PUBLISHABLE_KEY) {
      $('#setupProject').textContent = String(CFG.SUPABASE_URL || '').replace(/^https?:\/\//, '').replace(/\.supabase\.co.*/, '') || '-';
      show('#setupScreen');
      return;
    }

    try {
      sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: false,
          persistSession: true,
          autoRefreshToken: true
        }
      });
    } catch (e) {
      show('#setupScreen');
      return;
    }

    bindUi();
    registerDeepLink();

    await consumeAuthCallback(window.location.href);

    var got = await sb.auth.getSession();
    var session = got && got.data && got.data.session;
    if (session && session.user) {
      await enterApp(session.user);
    } else {
      showAuth();
    }

    sb.auth.onAuthStateChange(function (event, sess) {
      if (event === 'SIGNED_OUT') {
        user = null;
        showAuth();
      } else if (event === 'SIGNED_IN' && sess && sess.user && (!user || user.id !== sess.user.id)) {
        enterApp(sess.user);
      }
    });
  }

  function hideScreens() {
    ['#bootScreen', '#setupScreen', '#authScreen', '#onboardScreen'].forEach(function (s) { $(s).hidden = true; });
  }
  function show(sel) {
    hideScreens();
    $('#appShell').hidden = true;
    $(sel).hidden = false;
  }
  function showAuth() {
    show('#authScreen');
  }
  function showOnboard() {
    var email = (user && user.email) || '';
    $('#obEmail').textContent = email;
    if (!$('#obMyName').value) $('#obMyName').value = suggestName();
    if (!$('#obHouseName').value) $('#obHouseName').value = '우리 집';
    show('#onboardScreen');
  }
  function suggestName() {
    if (!user) return '';
    var md = user.user_metadata || {};
    var n = cleanName(md.name || md.full_name || md.nickname || '');
    if (n) return n.slice(0, 12);
    var email = String(user.email || '');
    return cleanName(email.split('@')[0]).slice(0, 12);
  }

  async function enterApp(u) {
    user = u;
    $('#bootScreen').hidden = true;
    try {
      await loadHouses();
    } catch (e) {
      $('#bootScreen').hidden = true;
      $('#authScreen').hidden = true;
      show('#onboardScreen');
      $('#obCreateErr').hidden = false;
      $('#obCreateErr').textContent = errText(e);
      return;
    }
    if (!houses.length) {
      showOnboard();
      return;
    }
    hideScreens();
    $('#appShell').hidden = false;
    await openHouse(houses[0].id);
    startEyes();
  }

  async function signInWithGoogle() {
    var btn = $('#btnGoogleLogin');
    var errEl = $('#authError');
    errEl.hidden = true;
    btn.disabled = true;
    try {
      var res = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: authRedirectUrl(),
          skipBrowserRedirect: true,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (res.error) throw res.error;
      if (!res.data || !res.data.url) throw new Error('로그인 주소를 받지 못했어요.');
      var Browser = plugin('Browser');
      if (isNative() && Browser) {
        await Browser.open({ url: res.data.url, presentationStyle: 'popover' });
      } else {
        window.location.href = res.data.url;
      }
    } catch (e) {
      errEl.textContent = errText(e);
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  function registerDeepLink() {
    var App = plugin('App');
    if (!App || !App.addListener) return;
    if (App.getLaunchUrl) {
      App.getLaunchUrl().then(function (res) {
        if (res && res.url) consumeAuthCallback(res.url);
      }).catch(function () {});
    }
    App.addListener('appUrlOpen', async function (ev) {
      var url = ev && ev.url;
      if (!url) return;
      var ok = await consumeAuthCallback(url);
      if (ok) {
        var Browser = plugin('Browser');
        if (Browser && Browser.close) { try { await Browser.close(); } catch (e) {} }
      }
    });
  }

  async function consumeAuthCallback(rawUrl) {
    if (!rawUrl || !sb) return false;
    var code = null, errDesc = null;
    try {
      var u = new URL(rawUrl);
      code = u.searchParams.get('code');
      errDesc = u.searchParams.get('error_description') || u.searchParams.get('error');
      if (!code && u.hash) {
        var hp = new URLSearchParams(u.hash.replace(/^#/, ''));
        code = hp.get('code');
      }
    } catch (e) { return false; }

    if (errDesc) {
      var errEl = $('#authError');
      if (errEl) {
        errEl.textContent = '로그인하지 못했어요. ' + decodeURIComponent(errDesc);
        errEl.hidden = false;
      }
      return false;
    }
    if (!code) return false;

    try {
      var res = await sb.auth.exchangeCodeForSession(code);
      if (res.error) throw res.error;
      if (window.location.search.indexOf('code=') >= 0) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      if (res.data && res.data.session && res.data.session.user) {
        await enterApp(res.data.session.user);
        showToast('로그인했어요');
        return true;
      }
      return true;
    } catch (e) {
      var el = $('#authError');
      if (el) { el.textContent = errText(e); el.hidden = false; }
      showAuth();
      return false;
    }
  }

  async function signOut() {
    await clearPushToken();          /* 이 기기의 알림 토큰을 내 계정에서 떼어 냅니다 */
    try { await sb.auth.signOut(); } catch (e) {}
    stopRealtime();
    stopNoticeWatch();
    resetNotices();
    user = null; house = null; houses = []; members = []; rooms = []; items = []; me = null; photoUrls = {};
    closeAllSheets();
    showAuth();
  }

  /* --------------------------------------------------------- 우리 집 만들기 */
  async function createHouse(name, myName) {
    var res = await sb.rpc('create_house', { p_name: name, p_display_name: myName });
    if (res.error) throw new Error(translateRpcError(res.error, '우리 집을 만들지 못했어요.'));
    var row = res.data || {};
    await loadHouses();
    if (!houses.length) throw new Error('우리 집이 만들어졌지만 목록을 읽지 못했어요. 잠시 뒤 다시 열어 주세요.');
    var id = row.id || houses[houses.length - 1].id;
    hideScreens();
    $('#appShell').hidden = false;
    await openHouse(id);
    startEyes();
    showToast('우리 집을 만들었어요');
  }

  async function joinHouse(code, myName) {
    var res = await sb.rpc('join_house_by_code', { p_code: code, p_display_name: myName });
    if (res.error) throw new Error(translateRpcError(res.error, '초대 코드로 들어가지 못했어요.'));
    var row = res.data || {};
    await loadHouses();
    if (!houses.length) throw new Error('집을 찾지 못했어요. 초대 코드를 다시 확인해 주세요.');
    var id = row.id || houses[houses.length - 1].id;
    hideScreens();
    $('#appShell').hidden = false;
    await openHouse(id);
    startEyes();
    showToast('가족과 같은 집에 들어왔어요');
  }

  function translateRpcError(e, fallback) {
    var m = (e && (e.message || e.details || e.hint)) || '';
    if (/초대 코드/.test(m)) return m;
    if (/P0002|no_data_found/i.test(m)) return '초대 코드를 찾지 못했어요. 코드를 다시 확인해 주세요.';
    if (/duplicate|already/i.test(m)) return '이미 이 집에 들어와 있어요.';
    if (/row-level security|permission denied/i.test(m)) return '이 작업을 할 권한이 없어요.';
    return m || fallback;
  }

  /* ------------------------------------------------------------------ 토스트 */
  var toastT = null;
  function showToast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  function showLoadError(msg) {
    var el = $('#loadErr');
    if (!el) return;
    $('#loadErrMsg').textContent = msg;
    el.hidden = false;
  }
  function hideLoadError() { var el = $('#loadErr'); if (el) el.hidden = true; }


  /* ================================================================ 지도 그림
     (미니앱에서 확정된 SVG — 지붕·마당 강아지·방 아이콘·가구를 그대로 옮겼습니다) */
  /* ---------- icons ---------- */
  var GLYPHS=[
    '<path d="M4 17v-9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9"/><path d="M3 17h18"/><path d="M4 13h16"/><path d="M6.5 9.5h4"/>',
    '<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M4 11h16"/><path d="M12 4.5V11"/>',
    '<path d="M3 10h18"/><path d="M5 10v9M19 10v9"/><path d="M9 6.5h6l-1-3H10z"/>',
    '<rect x="4" y="9" width="16" height="8" rx="2"/><path d="M4 9V7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V9"/><path d="M3 19h18"/>',
    '<path d="M12 13v7"/><path d="M12 13c-5-1-7-6-7-6 5-1 7 3 7 6z"/><path d="M12 13c5-1 7-6 7-6-5-1-7 3-7 6z"/><path d="M8.5 20h7"/>',
    '<rect x="4" y="7" width="16" height="12" rx="2"/><path d="M4 12h16"/><path d="M9 7V4.5h6V7"/>'
  ];
  var KIND_GLYPH={room:0,living:3,kitchen:2,entrance:5,storage:1,bath:2,pantry:1};
  function glyph(roomId){
    var g=KIND_GLYPH[roomKind(roomById(roomId))];
    if(g===undefined) g=0;
    return '<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">'+GLYPHS[g]+'</svg>';
  }

  /* ---------- house map ---------- */
  function mBed(x,y){
    return '<ellipse class="rug" cx="'+(x+30)+'" cy="'+(y+27)+'" rx="21" ry="3.4"/>'
      +'<rect class="flc" x="'+(x+6)+'" y="'+(y+2)+'" width="8" height="21" rx="3.5"/>'
      +'<rect class="fls" x="'+(x+11)+'" y="'+(y+7)+'" width="41" height="15" rx="5.5"/>'
      +'<rect class="flc" x="'+(x+14)+'" y="'+(y+3)+'" width="15" height="7" rx="3.5"/>'
      +'<path class="ln thin" d="M'+(x+17)+' '+(y+6.5)+'h9"/>'
      +'<path class="ln thin" d="M'+(x+31)+' '+(y+8)+'v14"/>'
      +'<path class="ln thin" d="M'+(x+37)+' '+(y+13)+'h10"/>';
  }
  function mSofaLamp(x,y){
    return '<ellipse class="rug" cx="'+(x+25)+'" cy="'+(y+27)+'" rx="22" ry="3.6"/>'
      +'<path class="fl" d="M'+(x+7)+' '+(y+14)+'v-4.5a3 3 0 0 1 3-3h24a3 3 0 0 1 3 3v4.5z"/>'
      +'<rect class="fl" x="'+(x+3)+'" y="'+(y+11)+'" width="41" height="13" rx="6"/>'
      +'<rect class="fla" x="'+(x+9)+'" y="'+(y+12.5)+'" width="9" height="6.5" rx="2.5"/>'
      +'<path class="ln thin" d="M'+(x+23)+' '+(y+11)+'v13"/>'
      +'<line class="ln" x1="'+(x+51)+'" y1="'+(y+8)+'" x2="'+(x+51)+'" y2="'+(y+24)+'"/>'
      +'<path class="fla" d="M'+(x+45)+' '+(y+9)+'h12l-3-6h-6z"/>'
      +'<line class="ln" x1="'+(x+46)+'" y1="'+(y+25)+'" x2="'+(x+56)+'" y2="'+(y+25)+'"/>';
  }
  function mStove(x,y){
    return '<rect class="fl" x="'+(x+3)+'" y="'+(y+16)+'" width="50" height="10" rx="3"/>'
      +'<circle class="flc" cx="'+(x+12)+'" cy="'+(y+21)+'" r="2.6"/>'
      +'<circle class="flc" cx="'+(x+20)+'" cy="'+(y+21)+'" r="2.6"/>'
      +'<path class="ln thin" d="M'+(x+29)+' '+(y+21)+'h20"/>'
      +'<rect class="fls" x="'+(x+25)+'" y="'+(y+8)+'" width="17" height="8" rx="3"/>'
      +'<line class="ln thin" x1="'+(x+23)+'" y1="'+(y+9)+'" x2="'+(x+44)+'" y2="'+(y+9)+'"/>'
      +'<path class="ln thin" d="M'+(x+29)+' '+(y+6)+'c-2.2 -2 1.4 -3.4 0 -5.6"/>'
      +'<path class="ln thin" d="M'+(x+36)+' '+(y+6)+'c-2.2 -2 1.4 -3.4 0 -5.6"/>'
      +'<rect class="flc" x="'+(x+5)+'" y="'+(y+10)+'" width="12" height="6" rx="2"/>'
      +'<circle class="fla" cx="'+(x+9)+'" cy="'+(y+8)+'" r="1.9"/>'
      +'<circle class="fls" cx="'+(x+14)+'" cy="'+(y+8.5)+'" r="1.5"/>';
  }
  function mDoor(x,y){
    return '<rect class="fl" x="'+(x+4)+'" y="'+(y+1)+'" width="20" height="26" rx="2.5"/>'
      +'<rect class="flc" x="'+(x+7)+'" y="'+(y+4)+'" width="14" height="7.5" rx="1.5"/>'
      +'<rect class="flc" x="'+(x+7)+'" y="'+(y+14.5)+'" width="14" height="7.5" rx="1.5"/>'
      +'<circle class="fla" cx="'+(x+20)+'" cy="'+(y+13.5)+'" r="1.7"/>'
      +'<rect class="fls" x="'+(x+29)+'" y="'+(y+19)+'" width="25" height="8" rx="2.5"/>'
      +'<path class="ln thin" d="M'+(x+34)+' '+(y+23)+'h15"/>'
      +'<path class="flc" d="M'+(x+36)+' '+(y+20)+'q1 -5 5 -5h3q4 0 5 5z"/>'
      +'<circle class="fla" cx="'+(x+50)+'" cy="'+(y+16.6)+'" r="1.8"/>';
  }
  function mStorage(x,y){
    return '<rect class="fl" x="'+(x+3)+'" y="'+(y+16)+'" width="23" height="12" rx="2.5"/>'
      +'<rect class="fls" x="'+(x+6)+'" y="'+(y+5)+'" width="18" height="11" rx="2.5"/>'
      +'<line class="ln thin" x1="'+(x+15)+'" y1="'+(y+5)+'" x2="'+(x+15)+'" y2="'+(y+16)+'"/>'
      +'<line class="ln thin" x1="'+(x+3)+'" y1="'+(y+11)+'" x2="'+(x+26)+'" y2="'+(y+11)+'"/>'
      +'<rect class="flc" x="'+(x+32)+'" y="'+(y+4)+'" width="24" height="14" rx="2.5"/>'
      +'<line class="ln" x1="'+(x+44)+'" y1="'+(y+4)+'" x2="'+(x+44)+'" y2="'+(y+18)+'"/>'
      +'<line class="ln thin" x1="'+(x+32)+'" y1="'+(y+11)+'" x2="'+(x+56)+'" y2="'+(y+11)+'"/>'
      +'<path class="fl" d="M'+(x+46)+' '+(y+25)+'h8l-1.4 4h-5.2z"/>'
      +'<path class="fls" d="M'+(x+50)+' '+(y+24)+'c-4 -1 -6 -5 -6 -5c4 -1 6 2 6 5z"/>'
      +'<path class="fls" d="M'+(x+50)+' '+(y+24)+'c4 -1 6 -5 6 -5c-4 -1 -6 2 -6 5z"/>';
  }
  function mBath(x,y){
    return '<rect class="fls" x="'+(x+3)+'" y="'+(y+12)+'" width="32" height="13" rx="6.5"/>'
      +'<line class="ln thin" x1="'+(x+7)+'" y1="'+(y+19)+'" x2="'+(x+31)+'" y2="'+(y+19)+'"/>'
      +'<circle class="flc" cx="'+(x+10)+'" cy="'+(y+9.5)+'" r="2.3"/>'
      +'<circle class="flc" cx="'+(x+15.5)+'" cy="'+(y+7.4)+'" r="1.7"/>'
      +'<circle class="flc" cx="'+(x+21)+'" cy="'+(y+10)+'" r="1.9"/>'
      +'<path class="ln" d="M'+(x+43)+' '+(y+26)+'V'+(y+13)+'a5 5 0 0 1 10 0"/>'
      +'<circle class="fla" cx="'+(x+53)+'" cy="'+(y+13)+'" r="2.6"/>'
      +'<line class="ln thin" x1="'+(x+51)+'" y1="'+(y+18)+'" x2="'+(x+51)+'" y2="'+(y+21)+'"/>'
      +'<line class="ln thin" x1="'+(x+55)+'" y1="'+(y+18)+'" x2="'+(x+55)+'" y2="'+(y+21)+'"/>';
  }
  function mPantry(x,y){
    return '<rect class="flc" x="'+(x+15)+'" y="'+(y+1)+'" width="32" height="27" rx="3"/>'
      +'<line class="ln thin" x1="'+(x+15)+'" y1="'+(y+10)+'" x2="'+(x+47)+'" y2="'+(y+10)+'"/>'
      +'<line class="ln thin" x1="'+(x+15)+'" y1="'+(y+19)+'" x2="'+(x+47)+'" y2="'+(y+19)+'"/>'
      +'<rect class="fls" x="'+(x+19)+'" y="'+(y+4)+'" width="5" height="6" rx="1"/>'
      +'<rect class="fla" x="'+(x+27)+'" y="'+(y+5)+'" width="5" height="5" rx="1"/>'
      +'<rect class="flc" x="'+(x+36)+'" y="'+(y+4)+'" width="6" height="6" rx="1"/>'
      +'<rect class="flc" x="'+(x+19)+'" y="'+(y+13)+'" width="6" height="6" rx="1"/>'
      +'<rect class="fls" x="'+(x+29)+'" y="'+(y+14)+'" width="5" height="5" rx="1"/>'
      +'<rect class="fla" x="'+(x+38)+'" y="'+(y+13)+'" width="4" height="6" rx="1"/>'
      +'<rect class="flc" x="'+(x+19)+'" y="'+(y+22)+'" width="5" height="5" rx="1"/>'
      +'<rect class="fls" x="'+(x+28)+'" y="'+(y+22)+'" width="6" height="5" rx="1"/>'
      +'<rect class="fla" x="'+(x+37)+'" y="'+(y+22)+'" width="5" height="5" rx="1"/>';
  }
  /* 방 종류는 id가 아니라 이름으로도 알아본다 (안방·아이방·서재 등은 모두 같은 침대 아이콘) */
  function roomKind(r){
    if(!r) return 'room';
    var id=String(r.id||''), nm=String(r.name||'');
    /* 좁은 공간 이름(거실화장실·안방화장실 등)이 '거실'로 먼저 잡히지 않게 욕실·주방·창고·펜트리·현관을 거실보다 먼저 본다 */
    if(id==='bath'||/화장실|욕실|샤워/.test(nm)) return 'bath';
    if(id==='kitchen'||/주방|부엌/.test(nm)) return 'kitchen';
    if(id==='storage'||/창고|베란다|발코니|다용도/.test(nm)) return 'storage';
    if(/펜트리|팬트리|식료품/.test(nm)) return 'pantry';
    if(id==='entrance'||/현관/.test(nm)) return 'entrance';
    if(id==='living'||/거실/.test(nm)) return 'living';
    return 'room';
  }
  function motifFor(r){
    var k=roomKind(r);
    return {living:mSofaLamp,kitchen:mStove,entrance:mDoor,storage:mStorage,bath:mBath,pantry:mPantry}[k] || mBed;
  }

  /* 지붕 실루엣에 처마 끝단을 한 덩어리로 붙여 이음선이 생기지 않게 한다 */
  var ROOF_D='M8 112 L152 24 Q170 9 188 24 L332 112 L334.5 112 Q339 112 339 117 Q339 122 334 122 H6 Q1 122 1 117 Q1 112 5.5 112 Z';
  /* 지붕 세로 높이 35% 슬림 — 지붕·굴뚝만 세로로 0.65배(처마 아래 y=112 기준) 눌러
     꼭대기 9 → 13.05, 처마 112 → 80 으로 올립니다. 방 지도(벽·마당)는 그대로라
     화면 위쪽에서 지도가 차지하는 자리가 그만큼 넓어집니다. (viewBox 136 → 106) */
  var ROOF_K=0.65, ROOF_Y0=112, EAVE_Y=80;
  var ROOF_DY=EAVE_Y-ROOF_K*ROOF_Y0;   /* 7.2 — 처마 아래(y=112)를 y=80 으로 올리는 이동값 */
  var ROOF_XF='translate(0,'+ROOF_DY.toFixed(2)+') scale(1,'+ROOF_K+')';
  function cloudPuff(x,y,sc){
    return '<g class="cloud" transform="translate('+x+','+y+') scale('+sc+')">'
      +'<ellipse cx="0" cy="0" rx="17" ry="8.5"/><ellipse cx="13" cy="4" rx="12" ry="6.5"/>'
      +'<ellipse cx="-14" cy="4" rx="11" ry="6"/><ellipse cx="1" cy="6.4" rx="18" ry="5"/></g>';
  }
  function bushPuff(x,y,sc){
    return '<g transform="translate('+x+','+y+') scale('+sc+')">'
      +'<ellipse cx="0" cy="7.5" rx="16" ry="3" fill="var(--ink)" opacity=".07"/>'
      +'<circle class="bush" cx="-8" cy="0" r="7.6"/><circle class="bush" cx="8" cy="0" r="7.6"/>'
      +'<circle class="bush" cx="0" cy="-5.4" r="8.6"/>'
      +'<circle class="bush-hi" cx="-3.4" cy="-8" r="2.8"/><circle class="bush-hi" cx="4.6" cy="-6.4" r="2.1"/></g>';
  }
  /* 마당에 앉아 있는 강아지 (꼬리 살랑살랑) */
  function pupArt(x,y,s){
    var earL='M-7 -25.5C-12.6 -26.6 -15.4 -21 -14.6 -15C-14.1 -11.2 -12 -9.2 -10.6 -9.6C-9.4 -9.9 -9.2 -12 -9.6 -15.4C-9.9 -18.6 -8.6 -23.2 -7 -25.5Z';
    return '<g transform="translate('+x+','+y+') scale('+s+')">'
      +'<ellipse cx="0" cy=".8" rx="13" ry="3.1" fill="var(--ink)" opacity=".07"/>'
      +'<g class="pup-tail"><path d="M9 -3.4c6 .8 9.6 -1.4 8.8 -5.6" fill="none" stroke="var(--ink)" stroke-width="5.8" stroke-linecap="round"/>'
        +'<path d="M9 -3.4c6 .8 9.6 -1.4 8.8 -5.6" fill="none" stroke="var(--pup)" stroke-width="3" stroke-linecap="round"/></g>'
      +'<path class="pup-body" d="M-10 0c-1.1 -7.4 .6 -12.6 6.4 -14.2h7.2c5.8 1.6 7.5 6.8 6.4 14.2z"/>'
      +'<rect class="pup-body" x="-6.6" y="-7.8" width="5.4" height="7.8" rx="2.6"/>'
      +'<rect class="pup-body" x="1.2" y="-7.8" width="5.4" height="7.8" rx="2.6"/>'
      +'<path class="pup-line" d="M-5.1 -1.3q1.2 1.1 2.4 0M2.7 -1.3q1.2 1.1 2.4 0" stroke-width="1"/>'
      +'<path d="M-7.4 -10.6Q0 -8 7.4 -10.6" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>'
      +'<circle cx="0" cy="-7.2" r="1.7" fill="var(--butter-deep)" stroke="var(--ink)" stroke-width="1"/>'
      +'<path class="pup-ear" d="'+earL+'"/><path class="pup-ear" d="'+earL+'" transform="scale(-1,1)"/>'
      +'<circle class="pup-body" cx="0" cy="-19.4" r="8.6"/>'
      +'<circle cx="-5.9" cy="-18.2" r="1.7" fill="var(--accent)" opacity=".26"/>'
      +'<circle cx="5.9" cy="-18.2" r="1.7" fill="var(--accent)" opacity=".26"/>'
      +'<ellipse class="pup-muzzle" cx="0" cy="-16.2" rx="4.6" ry="3.6"/>'
      +'<ellipse class="pup-ink" cx="0" cy="-17.3" rx="2.1" ry="1.5"/>'
      +'<path class="pup-line" d="M0 -15.8v1.1M0 -14.7q-1.5 1.7 -3 .3M0 -14.7q1.5 1.7 3 .3"/>'
      +'<circle class="pup-ink" cx="-3.5" cy="-20.9" r="1.5"/>'
      +'<circle class="pup-ink" cx="3.5" cy="-20.9" r="1.5"/>'
      +'<g transform="translate(4,-33)"><g class="pup-heart"><path d="M0 .4C-.9 -1.7 -3.7 -1.9 -3.7 .3c0 1.9 2.5 3.3 3.7 4.4C1.2 3.6 3.7 2.2 3.7 .3 3.7 -1.9 .9 -1.7 0 .4Z" fill="var(--accent)"/></g></g>'
      +'</g>';
  }
  /* 왼쪽 하늘을 포르르 날아가는 참새 — 날개를 펼치고 살짝 날갯짓합니다.
     (x,y)는 몸통 가운데, 오른쪽(집 쪽)을 보고 날아가요. */
  function sparrowArt(x,y,s){
    s = s || 1;
    return '<g class="sparrow" transform="translate('+x+','+y+') scale('+s+')">'
      +'<g class="spar-bob">'
        /* 먼 쪽 날개 — 몸 뒤에서 살짝 */
        +'<path class="spar-wing far" d="M-2.6 -3.6C-5 -8 -8.2 -11.6 -11.4 -13.8C-13 -15 -14.2 -13.4 -12.8 -11.8C-9.8 -8 -6.6 -4.8 -3.4 -2.2Z"/>'
        /* 꼬리 — 뒤로 길게 */
        +'<path class="spar-tail" d="M-7 -2.4C-11 -4 -14.4 -6.2 -17.2 -8.8C-14 -7.6 -10.8 -6.4 -8 -5C-7.4 -4.2 -7 -3.4 -7 -2.4Z"/>'
        +'<path class="spar-tail2" d="M-7 -0.8C-10.6 -1.8 -13.8 -3.2 -16.4 -5C-13.4 -4.2 -10.4 -3.4 -7.8 -2.8Z"/>'
        /* 몸통 */
        +'<ellipse class="spar-body" cx="0" cy="0" rx="9.6" ry="7.2" transform="rotate(-14)"/>'
        /* 배 — 크림색 */
        +'<path class="spar-belly" d="M-6 1C-5 -2.6 -1 -4.6 3.4 -4C5.6 -0.6 4.6 3 1.6 4.6C-1 5.8 -4.4 4.6 -6 1Z"/>'
        /* 가까운 날개 — 위로 활짝 */
        +'<path class="spar-wing" d="M-1 -5C0 -10 1.6 -15 4 -18.6C5.4 -20.8 8 -20.6 8.6 -18.4C9.4 -14 7 -8.4 3 -4.4C2 -3.4 0 -4 -1 -5Z"/>'
        +'<path class="spar-feather" d="M2.6 -8C4.4 -10.6 5.8 -13.4 6.6 -16"/>'
        /* 머리 · 갈색 이마 · 볼 · 부리 · 눈 */
        +'<circle class="spar-body" cx="8.4" cy="-5.4" r="6.4"/>'
        +'<ellipse class="spar-cap" cx="8.8" cy="-8.8" rx="5.4" ry="3"/>'
        +'<circle class="spar-cheek" cx="6.2" cy="-2.8" r="2.1"/>'
        +'<path class="spar-beak" d="M14.3 -6.5L19.4 -5.1L14.3 -3.4Z"/>'
        +'<circle class="spar-ink" cx="10.4" cy="-7" r="1.9"/>'
        +'<circle class="spar-glint" cx="9.8" cy="-7.8" r=".6"/>'
      +'</g></g>';
  }

  /* 지도 위쪽 그림 — 하늘 구름·굴뚝 연기·기와지붕 (방 칸은 HTML 로 그립니다) */
  function sceneTop(){
    var out=[];
    out.push('<defs>'
      +'<linearGradient id="eaveGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--ink);stop-opacity:.14"/><stop offset="1" style="stop-color:var(--ink);stop-opacity:0"/></linearGradient>'
      +'<clipPath id="roofClip"><path d="'+ROOF_D+'"/></clipPath>'
      +'</defs>');
    /* 구름 */
    out.push(cloudPuff(44,40,0.85));
    out.push(cloudPuff(312,32,0.7));
    out.push(cloudPuff(28,62,0.5));
    /* 굴뚝 연기 — 낮아진 굴뚝 끝 바로 위에서 피어오릅니다 */
    out.push('<circle class="smoke" cx="268" cy="18" r="4.4"/>');
    out.push('<circle class="smoke s2" cx="278" cy="11" r="3.4"/>');
    out.push('<circle class="smoke s3" cx="264" cy="5" r="2.8"/>');
    /* 지붕·굴뚝은 한 덩어리로 세로 0.65배 */
    out.push('<g transform="'+ROOF_XF+'">');
    /* 굴뚝 */
    out.push('<rect class="chimney" x="253" y="33" width="26" height="54" rx="5"/>');
    out.push('<rect class="chimney" x="247" y="26" width="38" height="11" rx="4"/>');
    out.push('<path class="brick" d="M254 47h24M254 61h24M254 75h24"/>');
    /* 지붕 + 기와선 */
    out.push('<path class="roof" d="'+ROOF_D+'"/>');
    var sh='';
    [42,60,78,96].forEach(function(y){ sh+='<path class="roof-line" d="M0 '+y+'H340"/>'; });
    [[42,60],[60,78],[78,96],[96,112]].forEach(function(pr,i){
      var step=(i%2? 27:23), off=(i%2? 13: 5);
      for(var x=off;x<340;x+=step) sh+='<path class="roof-line" d="M'+x+' '+pr[0]+'V'+pr[1]+'"/>';
    });
    out.push('<g clip-path="url(#roofClip)">'+sh+'</g>');
    /* 처마 널 (지붕 아래 띠) — 벽 위쪽 테두리를 덮습니다 (지붕과 같은 좌표계) */
    out.push('<g clip-path="url(#roofClip)"><rect class="eave-band" x="0" y="111.6" width="340" height="10.4"/></g>');
    out.push('<path class="roof-shine" d="M64 92 L110 64"/>');
    out.push('<path class="roof-shine" d="M232 74 L268 96" style="opacity:.18"/>');
    out.push('</g>');
    /* 처마 그늘 */
    out.push('<rect class="eaveshadow" x="26" y="'+(EAVE_Y+6.5)+'" width="288" height="8" rx="3"/>');
    /* 왼쪽 하늘을 날아가는 참새 — 구름과 지붕 사이 빈 하늘에 */
    out.push(sparrowArt(88, 27, 1.05));
    return out.join('');
  }

  /* 지도 아래쪽 그림 — 세로로 넓어진 잔디 마당 (벽 아래 g=10 에서 이어집니다)
     마당 캐릭터와 쪽지 말풍선은 이 위에 HTML 로 얹습니다(.yardnote).
     그림은 마당 높이(viewBox 340×220) 안에만 그려서 위 집 지도와 겹치지 않습니다. */
  function sceneYard(){
    var out=[], g=10, H=220;
    out.push('<path class="grass" d="M0 '+(g-2)+' Q50 '+(g-10)+' 100 '+(g-3)+' Q160 '+(g+3)+' 220 '+(g-4)+' Q286 '+(g-11)+' 340 '+(g-1)+' L340 '+H+' L0 '+H+' Z"/>');
    out.push('<path class="grass-top" d="M0 '+(g-2)+' Q50 '+(g-10)+' 100 '+(g-3)+' Q160 '+(g+3)+' 220 '+(g-4)+' Q286 '+(g-11)+' 340 '+(g-1)+'"/>');
    /* 집 앞 소품 — 관목·화분·현관 매트 (벽 바로 아래 띠) */
    out.push(bushPuff(26,g+15,1));
    out.push(bushPuff(314,g+17,0.94));
    out.push('<path class="leaf" d="M120 '+(g+22)+'c0 -8 -3 -13 -1 -19c4 5 4 12 1 19z"/>');
    out.push('<path class="leaf" d="M120 '+(g+21)+'c-6 -3 -10 -8 -10 -13c6 1 9 6 10 13z"/>');
    out.push('<path class="leaf" d="M120 '+(g+21)+'c6 -3 10 -8 10 -13c-6 1 -9 6 -10 13z"/>');
    out.push('<rect class="pot" x="109" y="'+(g+22)+'" width="22" height="4" rx="2"/>');
    out.push('<path class="pot" d="M110 '+(g+25)+'h20l-3 10h-14z"/>');
    out.push('<rect class="mat" x="150" y="'+(g+11)+'" width="52" height="12" rx="6"/>');
    out.push('<path class="mat-line" d="M160 '+(g+15)+'h10M160 '+(g+19)+'h10"/>');
    out.push('<ellipse class="stone" cx="224" cy="'+(g+30)+'" rx="9" ry="3.6"/>');
    out.push('<ellipse class="stone" cx="246" cy="'+(g+40)+'" rx="7.5" ry="3"/>');
    /* 잔디 결 — 마당이 넓어 보이게 */
    [[30,72],[16,118],[62,164],[84,198],[150,206],[214,200],[262,212],[316,202],[331,150],[334,96]].forEach(function (p) {
      var x=p[0], y=p[1];
      out.push('<path class="tuft" d="M'+x+' '+y+'q-3 -7 -6 -10M'+x+' '+y+'q0 -8 1 -12M'+x+' '+y+'q3 -6 7 -9"/>');
    });
    /* 꽃 */
    [[62,54],[38,102],[76,136],[150,214],[214,216],[300,212],[324,196]].forEach(function (p) {
      out.push('<circle class="flower" cx="'+p[0]+'" cy="'+p[1]+'" r="2.6"/><circle class="flower-c" cx="'+p[0]+'" cy="'+p[1]+'" r="1"/>');
    });
    /* 강아지는 마당 우체통 그림(#yardMail) 안에서 함께 그립니다 */
    return out.join('');
  }

  /* 마당에 서서 말풍선 쪽으로 손을 흔드는 캐릭터 (viewBox 120×168)
     한 가지 틀(머리·얼굴·몸·팔·신발)을 그대로 두고
     엄마는 번머리+앞치마+원피스, 아빠는 짧은 머리+안경+셔츠, 아들은 볼캡+티셔츠+반바지. */
  var QUEST_BODY = 'M58 66c-12.6 0-20.6 7.4-22.6 19.4L28 141c-.6 4.6 2.6 7.4 7.2 7.4h45.6c4.6 0 7.8-2.8 7.2-7.4l-7.4-55.6C78.6 73.4 70.6 66 58 66z';

  function roleArt(role, clipId) {
    var clip = 'url(#' + (clipId || 'qart-body') + ')';
    var arm = function (d) {
      return '<path d="'+d+'" fill="none" stroke="var(--ink)" stroke-width="12.5" stroke-linecap="round"/>'
        + '<path d="'+d+'" fill="none" stroke="var(--mom-skin)" stroke-width="8.5" stroke-linecap="round"/>';
    };
    var heart = function (x, y, sc, op) {
      return '<path d="M0 .4C-.9 -1.7 -3.7 -1.9 -3.7 .3c0 1.9 2.5 3.3 3.7 4.4C1.2 3.6 3.7 2.2 3.7 .3 3.7 -1.9 .9 -1.7 0 .4Z" transform="translate('+x+','+y+') scale('+sc+')" fill="var(--accent)" opacity="'+(op||'.8')+'"/>';
    };
    var out = [];
    out.push('<ellipse cx="58" cy="161" rx="31" ry="5.6" fill="var(--ink)" opacity=".09"/>');
    out.push('<rect class="mom-skin" x="51" y="56" width="14" height="14" rx="6"/>');   /* 목 */

    /* ---- 얼굴 뒤에 깔리는 머리 ---- */
    if (role === 'mom') {
      out.push('<circle class="mom-hair" cx="58" cy="15" r="11"/>');
      out.push('<circle class="mom-hair-hi" cx="54" cy="11" r="3.2"/>');
      out.push('<circle class="mom-hair" cx="58" cy="40" r="24"/>');
    } else if (role === 'son') {
      out.push('<path class="mom-hair" d="M38.4 41c-.4-12.4 8.2-21.4 19.6-21.4S78 28.6 77.6 41c-2.4-4.6-5.6-7.2-9.6-8.2-3.4 2.6-8 4-13.6 4-4.4 0-8-1-10.6-2.6-2.4 1.4-4.4 4-5.4 6.8z"/>');
      out.push('<circle class="mom-hair" cx="37.8" cy="43.6" r="4"/>');
      out.push('<circle class="mom-hair" cx="78.2" cy="43.6" r="4"/>');
    } else if (role === 'girl') {
      /* 단발 — 귀 옆으로 내려오는 짧은 머리 */
      out.push('<circle class="mom-hair" cx="58" cy="40" r="24"/>');
      out.push('<path class="mom-hair" d="M35.4 38c-.8 10.4 0 17.4 3 22 2 3 5.6 2 5.6-1.8V38z"/>');
      out.push('<path class="mom-hair" d="M80.6 38c.8 10.4 0 17.4-3 22-2 3-5.6 2-5.6-1.8V38z"/>');
    }

    out.push('<circle class="mom-skin" cx="58" cy="41" r="21.5"/>');   /* 얼굴 */

    /* ---- 얼굴 앞에 얹히는 머리·모자 ---- */
    if (role === 'mom') {
      out.push('<path class="mom-hair" d="M36.6 40c-.6-14 9-24 21.4-24s22 10 21.4 24c-1.8-6-4.6-9.4-7.8-10.8-4 3.8-10 5.4-17.4 4.4-4.4-.6-7-2-8.8-4.4-3.4 1.6-6.6 4.8-8.8 10.8z"/>');
    } else if (role === 'dad') {
      out.push('<path class="mom-hair" d="M36.6 40c-.6-14 9-24 21.4-24s22 10 21.4 24c-1.8-6-4.6-9.4-7.8-10.8-4 3.8-10 5.4-17.4 4.4-4.4-.6-7-2-8.8-4.4-3.4 1.6-6.6 4.8-8.8 10.8z"/>');
      out.push('<path class="mom-line" d="M58 18.6c-4.4 1.2-7.6 4.2-9.2 9"/>');   /* 가르마 */
      out.push('<circle class="mom-hair-hi" cx="52.6" cy="26.4" r="2.4"/>');
    } else if (role === 'girl') {
      /* 앞머리 + 옆으로 묶은 빨간 리본 */
      out.push('<path class="mom-hair" d="M36.6 40c-.6-14 9-24 21.4-24s22 10 21.4 24c-1.6-5.4-4.2-8.8-7.2-10.4-3.8 3.4-9.6 5-17.2 4.4-4.6-.4-7.6-1.8-9.6-4.4-3.4 1.6-6.4 4.6-8.8 10.4z"/>');
      out.push('<g transform="translate(40 19) rotate(-22)">'
        + '<path class="mom-cap" d="M0 0 -9.4 -5.2 -9.4 5.2z"/>'
        + '<path class="mom-cap" d="M0 0 9.4 -5.2 9.4 5.2z"/>'
        + '<circle class="mom-ink" cx="0" cy="0" r="1.9" opacity=".55"/></g>');
    } else {
      /* 볼캡 — 모자 통 + 앞챙 + 꼭지 */
      out.push('<path class="mom-cap" d="M37.4 31.8c1-10.4 9.4-17.2 20.6-17.2s19.6 6.8 20.6 17.2c0 1.4-1 2.4-2.4 2.4H39.8c-1.4 0-2.4-1-2.4-2.4z"/>');
      out.push('<path class="mom-cap" d="M36.4 33h43.2c1.8 0 2.8 1 2.8 2.2 0 1.2-1 2.2-2.8 2.2H36.4c-6.8 0-11.4-1-11.4-2.2 0-1.2 4.6-2.2 11.4-2.2z"/>');
      out.push('<circle class="mom-ink" cx="58" cy="14.6" r="1.7" opacity=".5"/>');
    }

    /* ---- 눈 · 볼 · 입 ---- */
    var ey = role === 'son' ? 43.5 : 43;
    var er = role === 'son' ? 2.4 : (role === 'dad' ? 1.9 : 2.1);
    out.push('<circle class="mom-ink" cx="50" cy="'+ey+'" r="'+er+'"/><circle class="mom-ink" cx="66" cy="'+ey+'" r="'+er+'"/>');
    var cr = role === 'son' ? 4 : 3.6;
    out.push('<circle cx="'+(role === 'son' ? 42 : 42.5)+'" cy="'+(role === 'son' ? 49.5 : 48)+'" r="'+cr+'" fill="var(--accent)" opacity=".24"/>');
    out.push('<circle cx="'+(role === 'son' ? 74 : 73.5)+'" cy="'+(role === 'son' ? 49.5 : 48)+'" r="'+cr+'" fill="var(--accent)" opacity=".24"/>');
    out.push(role === 'son'
      ? '<path class="mom-line" d="M52.6 49.8q5.4 5.6 10.8 0"/>'
      : '<path class="mom-line" d="M53 50.5q5 4.4 10 0"/>');
    if (role === 'dad') {   /* 동그란 안경 */
      out.push('<circle class="mom-glass" cx="50" cy="43" r="5.4"/><circle class="mom-glass" cx="66" cy="43" r="5.4"/>');
      out.push('<path class="mom-line" d="M55.4 43h5.2M44.6 42.4 40.4 41.2M71.4 42.4 75.6 41.2"/>');
    }

    /* ---- 옷 ---- */
    if (role === 'dad') {
      /* 조끼 위에 셔츠 깃·단추 — 한눈에 '아빠' 옷 */
      out.push('<path class="mom-apron" d="'+QUEST_BODY+'"/>');
      out.push('<path class="mom-dress" d="M58 66c-4.2 0-6.9 2.5-7.7 6.9L48 145h20l-2.3-72.1C64.9 68.5 62.2 66 58 66z"/>');
      out.push('<path class="mom-collar" d="M58 67.5 50.4 74l7.6 9 7.6-9z"/>');
      out.push('<circle class="mom-ink" cx="58" cy="92" r="1.05"/><circle class="mom-ink" cx="58" cy="102.5" r="1.05"/><circle class="mom-ink" cx="58" cy="113" r="1.05"/>');
      out.push('<path class="mom-line" d="M56.6 122h2.8"/>');
    } else if (role === 'son') {
      out.push('<path class="mom-dress" d="'+QUEST_BODY+'"/>');
      out.push(heart(58, 96, 2.1, '.72'));
      out.push('<g clip-path="' + clip + '"><rect class="mom-apron" x="20" y="121" width="80" height="34" rx="5"/></g>');   /* 반바지 */
      out.push('<path class="mom-line" style="stroke-opacity:.55" d="M58 123v17"/>');
      out.push('<path class="mom-line" d="M52.6 68q5.4 4 10.8 0"/>');
    } else if (role === 'girl') {
      /* 원피스 + 깃 + 가슴 리본 */
      out.push('<path class="mom-dress" d="'+QUEST_BODY+'"/>');
      out.push('<path class="mom-apron" d="M58 68 50.6 75.6 58 83.2 65.4 75.6z"/>');
      out.push('<g transform="translate(58 96)">'
        + '<path class="mom-cap" d="M0 0 -7.4 -4.1 -7.4 4.1z"/>'
        + '<path class="mom-cap" d="M0 0 7.4 -4.1 7.4 4.1z"/>'
        + '<circle class="mom-ink" cx="0" cy="0" r="1.6" opacity=".5"/></g>');
      out.push('<path class="mom-line" d="M52.8 68q5.2 4 10.4 0"/>');
    } else {
      out.push('<path class="mom-dress" d="'+QUEST_BODY+'"/>');
      out.push('<path class="mom-apron" d="M58 74c-6.6 0-10.8 3.6-10.8 9.4v43.2c0 4.4 4.2 7 10.8 7s10.8-2.6 10.8-7V83.4C68.8 77.6 64.6 74 58 74z"/>');
    }

    /* ---- 팔 (한 손은 아래로, 한 손은 말풍선 쪽으로) ---- */
    out.push(arm('M39 82c-4.6 4.4-7 11-7 18.6'));
    out.push('<circle class="mom-skin" cx="32" cy="105" r="6"/>');
    out.push(arm('M77 82c6.4-2.4 12-8.4 14.6-16.4'));
    out.push('<circle class="mom-skin" cx="93.5" cy="62" r="6.4"/>');
    if (role === 'mom' || role === 'girl') out.push(heart(101.5, 46, 1.5, '.8'));

    /* ---- 신발 ---- */
    out.push('<ellipse class="mom-shoe" cx="47" cy="151" rx="8" ry="4.6"/>');
    out.push('<ellipse class="mom-shoe" cx="69" cy="151" rx="8" ry="4.6"/>');
    return out.join('');
  }

  /* ================================================================ 마당 우체통
     가족 그림을 걷어 내고 그 자리에 우체통을 두고, 그 옆 아래에 강아지를 앉힙니다.
     우체통(#mailBtn)을 누르면 지금 받는 사람(To.)에게 쪽지를 쓰는 시트가 열립니다.
     우체통 바로 위에는 작은 크림색 '✏️ 편지 쓰기' 뱃지(+ ▾ 말꼬리)만 — 검은 화살표 없이.
     viewBox −2 −42 128×148 · 땅 y=96 */
  function mailboxArt() {
    var out = [];
    var ARCH = 'M10 48V30a24 24 0 0 1 48 0v18z';
    out.push('<defs>'
      +'<clipPath id="mboxClip"><path d="'+ARCH+'"/></clipPath>'
      +'<linearGradient id="mboxShadeG" x1="0" y1="0" x2="1" y2="0">'
        +'<stop offset="0" style="stop-color:var(--mbox-deep);stop-opacity:0"/>'
        +'<stop offset=".55" style="stop-color:var(--mbox-deep);stop-opacity:.55"/>'
        +'<stop offset="1" style="stop-color:var(--mbox-dark);stop-opacity:.95"/></linearGradient>'
      +'<linearGradient id="mboxBodyG" x1="0" y1="0" x2="0" y2="1">'
        +'<stop offset="0" style="stop-color:var(--mbox-hi);stop-opacity:.55"/>'
        +'<stop offset=".45" style="stop-color:var(--mbox);stop-opacity:0"/></linearGradient>'
      +'</defs>');
    /* 땅 그림자 */
    out.push('<ellipse class="mbox-shadow" cx="34" cy="97.4" rx="27" ry="3.4"/>');
    /* 기둥 — 나무 기둥 + 나뭇결 */
    out.push('<rect class="mbox-post" x="27" y="45" width="14" height="51" rx="6"/>');
    out.push('<path class="mbox-grain" d="M31 54c2.4 1.4 2.4 5.2 0 6.6M37.4 66c-2.4 1.4-2.4 5.2 0 6.6M31 80c2.4 1.4 2.4 4.6 0 6"/>');
    out.push('<path class="mbox-grain thin" d="M34.4 50v41"/>');
    /* 기둥 바닥 풀잎·꽃 */
    out.push('<path class="mbox-leaf" d="M25.4 97.6c-1.2-5.6-4-8.6-7.2-10.6c6.2-.4 9.4 4 9.2 10.6z"/>'
      +'<path class="mbox-leaf" d="M42.6 97.6c1.2-5.6 4-8.6 7.2-10.6c-6.2-.4-9.4 4-9.2 10.6z"/>');
    out.push('<path class="mbox-stem" d="M19.8 96.6c-.6-4.4-.4-7.6.6-10"/>'
      +'<circle class="mbox-petal" cx="20.8" cy="84.4" r="2.2"/><circle class="mbox-petal-c" cx="20.8" cy="84.4" r=".85"/>');
    /* 몸통 — 둥근 아치 지붕 + 오른쪽 그늘이 도는 둥근 입체 */
    out.push('<path class="mbox-body" d="'+ARCH+'"/>');
    out.push('<g clip-path="url(#mboxClip)">'
      +'<rect x="22" y="2" width="38" height="47" fill="url(#mboxShadeG)"/>'
      +'<rect x="4" y="2" width="56" height="47" fill="url(#mboxBodyG)"/>'
      +'</g>');
    out.push('<path class="mbox-hi" d="M16.6 45V31a17.4 17.4 0 0 1 5.6-12.6"/>');
    out.push('<path class="mbox-door" d="M17 48V31a17 17 0 0 1 34 0v17"/>');
    /* 지붕 턱 — 몸통 위에 살짝 두툼하게 덮인 빨간 지붕 */
    out.push('<path class="mbox-roof" d="M5 30a29 29 0 0 1 58 0h-5a24 24 0 0 0-48 0z"/>');
    out.push('<path class="mbox-roof-hi" d="M11.6 24.6a26 26 0 0 1 11-16.6"/>');
    /* 투입구로 삐져나온 크림색 편지 — 작은 빨간 하트 실링 (투입구 틀 뒤로 들어가요) */
    out.push('<g class="mbox-env" transform="translate(33.4 34.4) rotate(-6)">'
      +'<rect x="-8.6" y="-12.6" width="17.2" height="12.8" rx="1.8"/>'
      +'<path d="M-8.1 -12 0 -4.6 8.1 -12"/>'
      +'<path class="mbox-heart" d="M0 -6.2C-.8 -8 -3.8 -8.2 -3.8 -6c0 1.9 2.2 3.4 3.8 4.7C1.6 -2.6 3.8 -4.1 3.8 -6C3.8 -8.2 .8 -8 0 -6.2Z"/></g>');
    /* 투입구 — 황동 테두리 + 어두운 틈 */
    out.push('<rect class="mbox-trim" x="20.6" y="32.3" width="26.8" height="7.7" rx="3.85"/>');
    out.push('<rect class="mbox-slot" x="23" y="33.8" width="22" height="4.2" rx="2.1"/>');
    /* 황동 자물쇠 — 투입구 아래 작은 포인트 */
    out.push('<circle class="mbox-lock" cx="34" cy="45.6" r="2.9"/><path class="mbox-lockline" d="M34 44.2v2.6"/>');
    /* 깃발 */
    out.push('<g class="mbox-flag"><path class="mbox-flagpole" d="M58 40V15"/>'
      +'<path class="mbox-pennant" d="M58 15h15l-3.6 4.6L73 24H58z"/></g>');
    /* 우체통 옆 아래에 앉아 꼬리를 흔드는 강아지 */
    out.push('<g class="maildog" transform="translate(86 96) scale(1.2)">' + pupArt(0, 0, 1) + '</g>');
    /* 우체통 바로 위 작은 크림색 뱃지 — '✏️ 편지 쓰기' + ▾ 말꼬리 (검은 선 없이) */
    out.push('<g class="mailhint" aria-hidden="true"><g class="mh-nudge">');
    out.push('<path class="mh-tag" d="M8.8 -38.6H67.2A8.8 8.8 0 0 1 76 -29.8A8.8 8.8 0 0 1 67.2 -21H43L38 -16.4L33 -21H8.8A8.8 8.8 0 0 1 0 -29.8A8.8 8.8 0 0 1 8.8 -38.6Z"/>');
    /* 작은 연필 */
    out.push('<g class="mh-pencil" transform="translate(11.4 -30.1) rotate(-40)">'
      +'<rect class="mp-eraser" x="3.6" y="-1.7" width="1.8" height="3.4" rx=".7"/>'
      +'<rect class="mp-body" x="-1.4" y="-1.7" width="5" height="3.4" rx=".6"/>'
      +'<path class="mp-tip" d="M-1.4 -1.7L-4.8 0L-1.4 1.7Z"/>'
      +'<circle class="mp-lead" cx="-4.2" cy="0" r=".55"/></g>');
    out.push('<text class="mh-txt" x="44" y="-25.4" text-anchor="middle">편지 쓰기</text>');
    out.push('</g></g>');
    return out.join('');
  }

  /* 반바지 같은 옷 조각을 몸 실루엣 안으로 자르는 clipPath (아들 전용) */
  function roleArtClip(suf) {
    var id = 'qart-body' + (suf ? '-' + suf : '');
    return '<defs><clipPath id="' + id + '"><path d="' + QUEST_BODY + '"/></clipPath></defs>';
  }

  /* 방 칸 하나 = 방 이름 + 작은 방 아이콘 + 그 방 물건 칩 (칩은 끌어서 다른 방으로 옮길 수 있어요) */
  function roomTile(r, i, n){
    var list = itemsInRoom(r.id).slice().sort(byCreated);
    var wide = (n % 2 === 1) && (i === n - 1);
    var body;
    if (list.length) {
      body = list.map(function (it) {
        return '<button type="button" class="mchip ' + mcOfColor(byColorOf(it)) + '"'
          + ' data-open="' + esc(keyOf(it)) + '" data-item="' + esc(it.id) + '"'
          + ' aria-label="' + esc(it.name) + ' 자세한 위치 보기">' + esc(it.name) + '</button>';
      }).join('');
    } else {
      body = '<button type="button" class="rcadd" data-add="' + esc(r.id) + '" aria-label="' + esc(r.name) + '에 물건 등록">＋ 물건</button>';
    }
    return '<article class="roomcell k-' + roomKind(r) + (wide ? ' wide' : '') + '" data-room="' + esc(r.id) + '"'
      + ' role="button" tabindex="0" aria-label="' + esc(r.name) + ' · 물건 ' + list.length + '개">'
      + '<div class="rchead">'
        + '<svg class="rk" viewBox="0 0 60 33" aria-hidden="true">' + motifFor(r)(1, 1) + '</svg>'
        + '<span class="rcname">' + esc(r.name) + '</span>'
      + '</div>'
      + '<div class="rcchips">' + body + '</div>'
      + '<i class="rcfloor" aria-hidden="true"></i>'
      + '</article>';
  }

  function renderHouse(){
    var top = $('#houseTop'), yard = $('#houseYard'), grid = $('#roomGrid'), mail = $('#yardMail');
    if (top && !top.getAttribute('data-drawn')) { top.innerHTML = sceneTop(); top.setAttribute('data-drawn', '1'); }
    if (yard && !yard.getAttribute('data-drawn')) { yard.innerHTML = sceneYard(); yard.setAttribute('data-drawn', '1'); }
    if (mail && !mail.getAttribute('data-drawn')) { mail.innerHTML = mailboxArt(); mail.setAttribute('data-drawn', '1'); }
    renderNotice();
    if (!grid) return;
    var n = Math.max(1, rooms.length);
    grid.innerHTML = rooms.length
      ? rooms.map(function (r, i) { return roomTile(r, i, n); }).join('')
      : '<div class="rcempty">방이 아직 없어요 · 방 편집에서 방을 만들어 주세요</div>';
  }


  /* ================================================================ 렌더링 */
  var lastHouseSig = '';

  function renderHousePill() {
    var el = $('#hpAvs');
    if (!el) return;
    var out = '';
    var shown = members.slice(0, 2);
    shown.forEach(function (m) {
      var c = typeof m.color_index === 'number' ? m.color_index : 0;
      var mine = user && m.user_id === user.id;
      out += '<span class="hpav mc' + c + (mine ? ' on' : '') + '">' + esc(initialOf(m.display_name)) + '</span>';
    });
    if (members.length > shown.length) {
      out += '<span class="hpav add">+' + (members.length - shown.length) + '</span>';
    }
    el.innerHTML = out;
  }

  function houseSig() {
    return JSON.stringify({
      r: rooms.map(function (r) { return [r.id, r.name]; }),
      i: items.map(function (it) { return [it.id, it.room_id, it.name, it.detail, it.photo_path, it.created_at, byColorOf(it)]; }),
      m: members.map(function (m) { return [m.display_name, m.color_index]; })
    });
  }

  function render() {
    var sig = houseSig();
    if (sig !== lastHouseSig) { lastHouseSig = sig; renderHouse(); }

    var mapCard = $('#mapCard');
    document.body.classList.toggle('searching', !!q);
    if (q) {
      if (mapCard) mapCard.hidden = true;
      $('#searchPanel').hidden = false;
      renderSearch();
    } else {
      if (mapCard) mapCard.hidden = false;
      $('#searchPanel').hidden = true;
    }
    renderMapStates();
  }

  function renderMapStates() {
    $$('.roomcell').forEach(function (c) {
      var id = c.getAttribute('data-room');
      c.classList.toggle('sel', !q && id === selected);
      if (q) {
        c.classList.toggle('hit', items.some(function (it) { return it.room_id === id && itemMatches(it, q); }));
      } else {
        c.classList.remove('hit');
      }
    });
  }

  /* 물건 하나 = 칩 하나. 칩 색은 등록한 사람 색. 누르면 그 물건의 자세한 위치가 열린다. */
  function itemChip(it, hit) {
    return '<button type="button" class="ichip ' + mcOfColor(byColorOf(it)) + (hit ? ' hit' : '') + '" data-open="' + esc(keyOf(it)) + '" data-item="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' 자세한 위치 보기">'
      + markText(it.name, q ? qRaw : '') + '</button>';
  }

  /* 방 하나 = 카드 하나. 그 방의 물건을 등록자 색 칩으로 한 칸에 모아 보여 줍니다. */
  function roomCard(roomId, list, hits, showRoom) {
    return '<article class="gcard">'
      + (showRoom ? '<div class="ghead"><span class="rbadge">' + esc(roomName(roomId)) + '</span></div>' : '')
      + '<div class="gchips">' + list.map(function (it) { return itemChip(it, hits && hits[it.id]); }).join('') + '</div>'
      + '</article>';
  }

  /* ================================================ 칩을 꾹 눌러 다른 방으로 옮기기
     · 짧은 탭 = 자세한 위치 열기 (그대로 클릭)
     · 190ms 꾹 누르기(터치) 또는 끌기(마우스) = 칩이 손가락을 따라 떠서 이동
     · 드래그 중에는 touchmove 기본 동작을 막아 화면 세로 스크롤과 부딪히지 않습니다. */
  var dnd = null, dndHold = null, dndTimer = null, dndSuppress = false, lastTouchAt = 0;

  function moveItemRoom(it, to) {
    if (!it || !to || it.room_id === to) return;
    var prev = it.room_id;
    it.room_id = to;
    render();
    var nm = roomName(to);
    showToast(nm + roParticle(nm) + ' 옮겼어요!');
    if (!sb) return;
    var fail = function () {
      it.room_id = prev;
      render();
      showToast('옮기지 못했어요. 다시 한 번 해 주세요.');
    };
    sb.from('findme_items').update({ room_id: to }).eq('id', it.id).then(function (res) {
      if (res && res.error) fail();
    }, fail);
  }

  function dndChipOf(e) {
    return (e.target && e.target.closest) ? e.target.closest('.mchip') : null;
  }

  function dndBegin(chip, x, y) {
    if (dnd) return;
    var cell = chip.closest('.roomcell');
    if (!cell) return;
    var r = chip.getBoundingClientRect();
    var ghost = chip.cloneNode(true);
    ghost.removeAttribute('data-open');
    ghost.removeAttribute('data-item');
    ghost.removeAttribute('aria-label');
    ghost.className = chip.className + ' mghost';
    ghost.style.width = r.width + 'px';
    ghost.style.left = r.left + 'px';
    ghost.style.top = r.top + 'px';
    document.body.appendChild(ghost);
    dnd = {
      chip: chip, ghost: ghost, itemId: chip.getAttribute('data-item'),
      from: cell.getAttribute('data-room'), cellEl: cell, hint: null,
      ox: x - r.left, oy: y - r.top
    };
    chip.classList.add('srconce');
    document.body.classList.add('chdnd');
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) {}
  }

  function dndMove(x, y) {
    if (!dnd) return;
    dnd.ghost.style.left = (x - dnd.ox) + 'px';
    dnd.ghost.style.top = (y - dnd.oy) + 'px';
    /* 화면 위·아래 끝에 닿으면 천천히 따라 스크롤 (너무 빨리 튀지 않게 초당 ~280px) */
    var vh = window.innerHeight, now = Date.now();
    if (!dnd.lastScroll || now - dnd.lastScroll > 50) {
      if (y < 70) { window.scrollBy(0, -14); dnd.lastScroll = now; }
      else if (y > vh - 70) { window.scrollBy(0, 14); dnd.lastScroll = now; }
    }
    var el = document.elementFromPoint(x, y);
    var cell = (el && el.closest) ? el.closest('.roomcell') : null;
    if (cell === dnd.cellEl) cell = null;
    if (cell === dnd.hint) return;
    if (dnd.hint) dnd.hint.classList.remove('drop-on');
    dnd.hint = cell;
    if (cell) cell.classList.add('drop-on');
  }

  function dndAbort() {
    if (!dnd) return;
    var d = dnd;
    dnd = null;
    document.body.classList.remove('chdnd');
    d.chip.classList.remove('srconce');
    if (d.hint) d.hint.classList.remove('drop-on');
    if (d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
  }

  function dndEnd(x, y) {
    if (!dnd) return;
    var d = dnd;
    dnd = null;
    document.body.classList.remove('chdnd');
    d.chip.classList.remove('srconce');
    if (d.hint) d.hint.classList.remove('drop-on');
    dndSuppress = true;
    setTimeout(function () { dndSuppress = false; }, 420);
    var el = document.elementFromPoint(x, y);
    var cell = (el && el.closest) ? el.closest('.roomcell') : null;
    var to = cell ? cell.getAttribute('data-room') : '';
    if (!to || to === d.from) {
      /* 같은 방(또는 방 밖)에 떨어뜨리면 원래 자리로 살짝 돌아갑니다 (DB 호출 없음) */
      var r = d.chip.getBoundingClientRect();
      d.ghost.classList.add('back');
      d.ghost.style.left = r.left + 'px';
      d.ghost.style.top = r.top + 'px';
      setTimeout(function () { if (d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost); }, 210);
      return;
    }
    if (d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    var it = findItem(d.itemId);
    if (it) moveItemRoom(it, to);
  }

  function dndArm(chip, x, y) {
    clearTimeout(dndTimer);
    dndHold = { chip: chip, x: x, y: y, moved: false };
    dndTimer = setTimeout(function () {
      if (!dndHold || dndHold.moved || dnd) return;
      dndBegin(dndHold.chip, dndHold.x, dndHold.y);
      if (dnd) dndMove(dndHold.x, dndHold.y);
    }, 190);
  }

  function bindDragAndDrop() {
    var grid = $('#roomGrid');
    if (!grid) return;

    /* ---- 터치: 꾹 눌러(190ms) 끌기. 그 전에 손가락이 움직이면 그냥 스크롤 ---- */
    grid.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      var chip = dndChipOf(e);
      if (!chip) return;
      var t = e.touches[0];
      dndArm(chip, t.clientX, t.clientY);
    }, { passive: true });

    grid.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (!t) return;
      if (dnd) { e.preventDefault(); dndMove(t.clientX, t.clientY); return; }
      if (dndHold) {
        var dx = t.clientX - dndHold.x, dy = t.clientY - dndHold.y;
        if (Math.sqrt(dx * dx + dy * dy) > 10) { dndHold.moved = true; clearTimeout(dndTimer); }
      }
    }, { passive: false });

    grid.addEventListener('touchend', function (e) {
      clearTimeout(dndTimer);
      lastTouchAt = Date.now();
      var t = e.changedTouches[0];
      if (dnd) {
        if (t) dndEnd(t.clientX, t.clientY);
        e.preventDefault();
      }
      dndHold = null;
    });

    grid.addEventListener('touchcancel', function () {
      clearTimeout(dndTimer);
      lastTouchAt = Date.now();
      dndAbort();
      dndHold = null;
    });

    /* ---- 마우스: 누른 채 5px 넘게 끌면 바로 드래그 ---- */
    grid.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || dnd) return;
      if (Date.now() - lastTouchAt < 700) return;
      var chip = dndChipOf(e);
      if (!chip) return;
      e.preventDefault();
      dndArm(chip, e.clientX, e.clientY);
    });

    window.addEventListener('mousemove', function (e) {
      if (dnd) { dndMove(e.clientX, e.clientY); return; }
      if (!dndHold) return;
      var dx = e.clientX - dndHold.x, dy = e.clientY - dndHold.y;
      if (Math.sqrt(dx * dx + dy * dy) > 5) {
        clearTimeout(dndTimer);
        dndBegin(dndHold.chip, dndHold.x, dndHold.y);
        if (dnd) dndMove(e.clientX, e.clientY);
      }
    });

    window.addEventListener('mouseup', function (e) {
      clearTimeout(dndTimer);
      if (dnd) dndEnd(e.clientX, e.clientY);
      dndHold = null;
    });

    grid.addEventListener('contextmenu', function (e) {
      if (dnd || dndHold) e.preventDefault();
    });

    /* 끌고 난 뒤 손을 뗄 때 생기는 클릭은 상세 열기로 이어지지 않게 막습니다 */
    document.addEventListener('click', function (e) {
      if (!dndSuppress) return;
      if (e.target.closest && e.target.closest('.mchip')) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
  }

  function renderSearch() {
    /* 방마다 카드 하나: 그 방에서 걸린 물건을 칩으로 모읍니다. */
    var byRoom = {}, roomIds = [], hits = {}, hitsTotal = 0, total = 0;
    items.forEach(function (it) {
      if (q && !itemMatches(it, q)) return;
      if (!byRoom[it.room_id]) { byRoom[it.room_id] = []; roomIds.push(it.room_id); }
      byRoom[it.room_id].push(it);
      total++;
      if (q && norm(it.name).indexOf(q) >= 0) { hits[it.id] = 1; hitsTotal++; }
    });
    /* 이름이 걸린 물건이 많은 방을 먼저, 그다음 집 지도 순서대로. */
    roomIds.sort(function (a, b) {
      var ha = 0, hb = 0;
      byRoom[a].forEach(function (it) { if (hits[it.id]) ha++; });
      byRoom[b].forEach(function (it) { if (hits[it.id]) hb++; });
      return (hb - ha) || (roomIndex(a) - roomIndex(b));
    });
    roomIds.forEach(function (id) { byRoom[id].sort(byCreated); });
    $('#searchTitle').textContent = '‘' + qRaw + '’';
    $('#searchMeta').textContent = roomIds.length ? (hitsTotal ? '이름 일치 ' + hitsTotal + '개 · ' : '') + '물건 ' + total + '개' : '못 찾았어요';
    var el = $('#searchList');
    if (!roomIds.length) {
      el.innerHTML = '<div class="empty">'
        + '<svg viewBox="0 0 120 74" style="width:104px;height:64px;margin:0 auto 6px;display:block" aria-hidden="true">'
          + '<ellipse cx="45" cy="40" rx="18" ry="19" fill="var(--card)" stroke="var(--ink)" stroke-width="2.6"/>'
          + '<ellipse cx="80" cy="40" rx="18" ry="19" fill="var(--card)" stroke="var(--ink)" stroke-width="2.6"/>'
          + '<circle cx="45" cy="46" r="7" fill="var(--ink)"/><circle cx="80" cy="46" r="7" fill="var(--ink)"/>'
          + '<circle cx="42.5" cy="43" r="2.3" fill="var(--bg)"/><circle cx="77.5" cy="43" r="2.3" fill="var(--bg)"/>'
          + '<path d="M58 66 q4.5 -4 9 0" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round"/>'
        + '</svg>'
        + '<div class="big">‘' + esc(qRaw) + '’은 아직 등록된 물건이 없어요</div>'
        + '<p>어디에 두는지 알려 주면<br />다음부턴 바로 찾아드릴게요.</p>'
        + '<button type="button" class="btn primary" data-add-q="1">‘' + esc(qRaw) + '’ 물건 추가하기</button>'
        + '</div>';
      return;
    }
    el.innerHTML = roomIds.map(function (id) { return roomCard(id, byRoom[id], hits, true); }).join('');
    $$('.gcard', el).forEach(function (node, i) { node.style.animationDelay = (i * 45) + 'ms'; });
  }

  /* ================================================================ 시트 공통 */
  var openCount = 0;
  function openSheetEl(wrap) {
    if (!wrap || !wrap.hidden) return;
    wrap.hidden = false;
    openCount++;
    document.body.classList.add('lock');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { wrap.classList.add('open'); });
    });
  }
  function closeSheetEl(wrap) {
    if (!wrap || wrap.hidden) return;
    wrap.classList.remove('open');
    openCount = Math.max(0, openCount - 1);
    if (!openCount) document.body.classList.remove('lock');
    setTimeout(function () {
      if (!wrap.classList.contains('open')) wrap.hidden = true;
    }, 300);
  }
  function closeAllSheets() {
    ['#sheetWrap', '#detailWrap', '#famWrap', '#roomWrap', '#setWrap', '#noticeWrap'].forEach(function (s) {
      var el = $(s);
      if (el) { el.classList.remove('open'); el.hidden = true; }
    });
    openCount = 0;
    document.body.classList.remove('lock');
    sheetOpen = detailOpen = famOpen = roomOpen = setOpen = false;
    noticeOpen = false;
    noticePickRow = -1;
    var np = $('#noticePicker'); if (np) np.hidden = true;
  }

  /* ============================================================ 자세한 위치 */
  var detailWrap = $('#detailWrap'), detailBody = $('#dBody');
  var detailOpen = false, detailState = null;

  function groupByKey(key) {
    var gs = allGroups();
    for (var i = 0; i < gs.length; i++) if (gs[i].key === key) return gs[i];
    return null;
  }

  function openDetail(key, itemId) {
    detailState = { key: key, itemId: itemId || '' };
    if (!renderDetail()) return;
    setTimeout(prebuildShareCard, 350);   /* 카톡 버튼 누르는 순간 바로 보낼 수 있게 미리 */
    if (detailOpen) return;
    openSheetEl(detailWrap);
    detailOpen = true;
  }

  function renderDetail() {
    if (!detailState) return false;
    var g = groupByKey(detailState.key);
    if (!g && detailState.itemId) {
      var it0 = findItem(detailState.itemId);
      if (it0) {
        var gs = allGroups();
        for (var i = 0; i < gs.length; i++) {
          if (gs[i].items.some(function (x) { return x.id === it0.id; })) { g = gs[i]; detailState.key = g.key; break; }
        }
      }
    }
    if (!g) { closeDetail(true); return false; }
    var it = null;
    g.items.forEach(function (x) { if (x.id === detailState.itemId) it = x; });
    if (!it) it = g.items[0];
    detailState.itemId = it.id;

    var title = it.name;
    var dcount = g.items.length;
    var delAsk = dcount > 1
      ? '이 자리에 있는 물건 <b>' + dcount + '개</b>를 한꺼번에 지울까요?<br />적어 둔 자세한 위치도 함께 사라져요.'
      : '이 물건을 지울까요?<br />적어 둔 자세한 위치도 함께 사라져요.';
    var purl = g.photo_path ? photoUrl(g.photo_path) : '';
    var photo = purl
      ? '<button type="button" class="dphoto hasimg" data-zoom="' + esc(purl) + '" aria-label="' + esc(title) + ' 사진 크게 보기">'
          + '<img src="' + esc(purl) + '" alt="' + esc(title) + ' 사진" />'
          + '<span class="dzoom" aria-hidden="true">⤢</span>'
        + '</button>'
      : '<div class="dphoto noimg">' + glyph(g.room_id) + '<span class="dph-note">사진을 넣으면 여기에 크게 보여요</span></div>';
    var loc = g.detail
      ? '<div class="dloc"><div class="dlochead"><span aria-hidden="true">📍</span> 자세한 위치</div><p class="big">' + markText(g.detail, q ? qRaw : '') + '</p></div>'
      : '<div class="dloc empty"><div class="dlochead"><span aria-hidden="true">📍</span> 자세한 위치</div><p>아직 자세한 위치를 안 적었어요. 수정하기로 몇 번째 칸인지 적어 두면 가족도 바로 찾아요.</p></div>';

    var siblings = '';
    if (g.items.length > 1) {
      siblings = '<div class="dsect"><p class="seclabel">같이 있는 물건 <span class="rmeta">' + g.items.length + '개</span></p>'
        + '<div class="chips">' + g.items.map(function (x) {
          var on = x.id === it.id;
          return '<button type="button" class="tag' + (on ? ' hit' : '') + '" data-open="' + esc(g.key) + '" data-item="' + esc(x.id) + '">' + esc(x.name) + '</button>';
        }).join('') + '</div></div>';
    }

    detailBody.innerHTML = '<div class="dtop">'
        + '<span class="rbadge">' + esc(roomName(g.room_id)) + '</span>'
        + '<button type="button" class="dsh" data-share-detail="1" aria-label="카톡 보내기" title="카톡 보내기">'
          + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.4c-4.9 0-8.9 3.1-8.9 7 0 2.4 1.7 4.6 4.3 5.8l-1 3.4c-.1.5.4.8.8.6l3.9-2.6c.3.1.6.1.9.1 4.9 0 8.9-3.1 8.9-7s-4-7.3-8.9-7.3z"/></svg>'
        + '</button>'
        + '<span class="spacer"></span>'
        + '<button type="button" class="xbtn" data-close-detail aria-label="닫기">✕</button>'
      + '</div>'
      + '<h3 class="dtitle" id="dTitle">' + markText(title, q ? qRaw : '') + '</h3>'
      + photo
      + loc
      + siblings
      + '<div class="dsect"><p class="seclabel">등록한 사람</p>'
        + '<span class="who ' + mcOfColor(byColorOf(it)) + '"><i class="wd" aria-hidden="true"></i>' + esc(byNameOf(it)) + '</span>'
      + '</div>'
      + '<div class="confirm dconfirm" id="dConfirm" hidden>'
        + '<p>' + delAsk + '</p>'
        + '<div class="row">'
          + '<button type="button" class="btn ghost" data-del-cancel="1">취소</button>'
          + '<button type="button" class="btn danger" data-del-yes="1">지우기</button>'
        + '</div>'
      + '</div>'
      + '<div class="dfoot dfoot2" id="dFoot">'
        + '<button type="button" class="btn ddel" data-del-detail="1" aria-label="이 물건 삭제">삭제</button>'
        + '<button type="button" class="btn primary" data-edit="' + esc(g.key) + '" data-edit-item="' + esc(it.id) + '">수정하기</button>'
      + '</div>';
    return true;
  }

  /* ---- 자세한 위치를 카톡으로 보내기 (카드 이미지 + 문구) ---- */
  function detailShareText(it, g) {
    var where = roomName(g.room_id);
    if (g.detail) where += ' · ' + String(g.detail).replace(/\s*\n\s*/g, ' · ').trim();
    return '📍 [찾아줘] ' + it.name + '\n위치: ' + where;
  }
  function detailNow() {
    if (!detailState) return null;
    var g = groupByKey(detailState.key);
    if (!g) return null;
    var it = null;
    g.items.forEach(function (x) { if (x.id === detailState.itemId) it = x; });
    if (!it) it = g.items[0];
    return it ? { item: it, group: g } : null;
  }
  function isShareCancel(err) {
    var m = (err && (err.name + ' ' + (err.message || err.error || ''))) || '';
    return /abort|cancel/i.test(m) || (err && err.errorCode === 'ERR_CANCELED');
  }
  async function copyDetailShare(text, quiet) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else fallback();
    } catch (e) { fallback(); }
    if (!quiet) showToast('위치 안내 문구를 복사했어요. 카톡에 붙여넣어 주세요!');
  }

  /* ---- 상세 화면 그대로 한 장에 담는 공유 카드 (900px 기준 · 2배로 선명하게) ---- */
  var CARD_W = 900;
  var CARD_PAD = 64;
  var CARD_SCALE = 2;
  var CARD_FONT_D = 'Jua, "Noto Sans KR", "Malgun Gothic", sans-serif';
  var CARD_FONT_B = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  var CARD = {
    bg: '#FFFBF4', ink: '#241E1B', sub: '#6E5F53', mute: '#A2907F',
    line: '#E4D1AE', sage: '#2E6F5B', sageSoft: '#E1F0E9',
    accent: '#E75F3D', butter: '#FFF3D6', butterLine: '#FFE6B3'
  };
  var MEMBER_DOTS = ['#3C8D73', '#4A8BC0', '#8B6FC9', '#D89434', '#D06780', '#88A845'];
  var cardMeasureCtx = null;
  var shareCardCache = {};      /* key → { blob, at } */
  var shareCardPending = {};    /* key → Promise */
  var detailSharing = false;

  function cardFont(size, kind) {
    return (kind === 'd' ? '400 ' : '700 ') + size + 'px ' + (kind === 'd' ? CARD_FONT_D : CARD_FONT_B);
  }
  function cardCtx() {
    if (!cardMeasureCtx) {
      var c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      cardMeasureCtx = c.getContext('2d');
    }
    return cardMeasureCtx;
  }
  function cardRoundRect(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }
  /* 긴 한국어도 칸을 넘지 않게 줄바꿈 (띄어쓰기 우선, 한 글자씩) */
  function cardWrap(ctx, text, maxW, maxLines) {
    var lines = [];
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (para) {
      var words = para.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
      if (!words.length) { lines.push(''); return; }
      var line = '';
      words.forEach(function (w) {
        var t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width <= maxW) { line = t; return; }
        if (line) { lines.push(line); line = ''; }
        var cur = '';
        for (var i = 0; i < w.length; i++) {
          var t2 = cur + w.charAt(i);
          if (cur && ctx.measureText(t2).width > maxW) { lines.push(cur); cur = w.charAt(i); }
          else cur = t2;
        }
        line = cur;
      });
      if (line) lines.push(line);
    });
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      var last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
      lines[maxLines - 1] = last + '…';
    }
    return lines.length ? lines : [''];
  }
  function cardLayout(it, g, photo) {
    var ctx = cardCtx();
    var innerW = CARD_W - CARD_PAD * 2;
    ctx.font = cardFont(60, 'd');
    var titleLines = cardWrap(ctx, it && it.name, innerW, 3);
    var titleH = titleLines.length * 74;
    var photoH;
    if (photo && photo.naturalWidth && photo.naturalHeight) {
      var ar = photo.naturalHeight / photo.naturalWidth;
      photoH = Math.round(Math.min(560, Math.max(300, innerW * ar)));
    } else {
      photoH = 320;
    }
    var detailText = g && g.detail ? String(g.detail).replace(/\s*\n\s*/g, ' · ').trim() : '';
    ctx.font = cardFont(38, 'd');
    var detailLines = detailText ? cardWrap(ctx, detailText, innerW - 68, 4) : [];
    var bodyLines = Math.max(1, detailLines.length);
    var locH = 34 + 30 + 16 + bodyLines * 54 + 30;
    var titleY = CARD_PAD + 48 + 44;
    var photoTop = titleY + titleH + 36;
    var locTop = photoTop + photoH + 34;
    var footTop = locTop + locH + 40;
    var height = Math.max(1000, footTop + 40 + CARD_PAD);
    if (height > 1000) footTop = height - CARD_PAD - 40;
    return {
      innerW: innerW, titleLines: titleLines, titleH: titleH,
      detailText: detailText, detailLines: detailLines,
      photoH: photoH, locH: locH, locTop: locTop,
      titleY: titleY, photoTop: photoTop, footTop: footTop, height: height
    };
  }
  function drawCardPhotoBox(ctx, x, y, w, h) {
    ctx.save();
    cardRoundRect(ctx, x, y, w, h, 30);
    ctx.fillStyle = '#F5EDDF';
    ctx.fill();
    ctx.restore();
  }
  function drawCardPlaceholder(ctx, x, y, w, h, note) {
    var grd = ctx.createLinearGradient(x, y, x, y + h);
    grd.addColorStop(0, '#FFF3D6');
    grd.addColorStop(1, '#FFF9EC');
    ctx.save();
    cardRoundRect(ctx, x, y, w, h, 30);
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.clip();
    /* 액자 아이콘 */
    var cx = x + w / 2, cy = y + h / 2 - 14;
    ctx.strokeStyle = 'rgba(46,111,91,.55)';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    cardRoundRect(ctx, cx - 46, cy - 38, 92, 76, 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 18, cy - 12, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 42, cy + 32);
    ctx.lineTo(cx - 8, cy - 2);
    ctx.lineTo(cx + 12, cy + 18);
    ctx.lineTo(cx + 26, cy + 6);
    ctx.lineTo(cx + 42, cy + 32);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.font = cardFont(25, 'b');
    ctx.fillStyle = CARD.mute;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(note || '사진을 넣으면 여기에 크게 보여요', x + w / 2, y + h - 46);
    ctx.restore();
  }
  function drawCard(ctx, it, g, photo, L) {
    var W = CARD_W, P = CARD_PAD, IW = L.innerW;
    /* 바탕 — 크림 + 위쪽 은은한 버터빛 */
    ctx.fillStyle = CARD.bg;
    ctx.fillRect(0, 0, W, L.height);
    var bg = ctx.createLinearGradient(0, 0, 0, Math.round(L.height * 0.42));
    bg.addColorStop(0, 'rgba(255,243,214,.85)');
    bg.addColorStop(1, 'rgba(255,251,244,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, Math.round(L.height * 0.42));

    /* 위쪽 — 방 배지 */
    var roomText = roomName(g.room_id) || '기타';
    ctx.save();
    ctx.font = cardFont(27, 'b');
    var badgeW = Math.min(IW * 0.66, ctx.measureText(roomText).width + 52);
    cardRoundRect(ctx, P, CARD_PAD, badgeW, 48, 24);
    ctx.fillStyle = CARD.sageSoft;
    ctx.fill();
    ctx.fillStyle = CARD.sage;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(roomText, P + 26, CARD_PAD + 25, badgeW - 48);
    ctx.restore();

    /* 위쪽 — 눈 로고 + 찾아줘 */
    ctx.save();
    var eyeS = 44, eyeX = W - P - eyeS, eyeY = CARD_PAD + 2;
    ctx.font = cardFont(30, 'd');
    ctx.fillStyle = CARD.ink;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('찾아줘', eyeX - 14, eyeY + eyeS / 2);
    ctx.restore();
    ctx.save();
    cardRoundRect(ctx, eyeX, eyeY, eyeS, eyeS, 14);
    ctx.fillStyle = '#FFF3D6';
    ctx.fill();
    ctx.strokeStyle = CARD.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = CARD.ink;
    ctx.beginPath();
    ctx.arc(eyeX + eyeS / 2 - 8, eyeY + eyeS / 2, 3.6, 0, Math.PI * 2);
    ctx.arc(eyeX + eyeS / 2 + 8, eyeY + eyeS / 2, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    /* 물건 이름 */
    ctx.save();
    ctx.font = cardFont(60, 'd');
    ctx.fillStyle = CARD.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    L.titleLines.forEach(function (line, i) {
      ctx.fillText(line, P, L.titleY + i * 74);
    });
    ctx.restore();

    /* 사진 */
    if (photo) {
      drawCardPhotoBox(ctx, P, L.photoTop, IW, L.photoH);
      var iw = photo.naturalWidth, ih = photo.naturalHeight;
      var s = Math.min(IW / iw, L.photoH / ih);
      var dw = Math.max(1, Math.round(iw * s)), dh = Math.max(1, Math.round(ih * s));
      ctx.save();
      cardRoundRect(ctx, P, L.photoTop, IW, L.photoH, 30);
      ctx.clip();
      /* 세로 사진은 양옆이 비므로, 같은 사진을 꽉 채워 흐리게 깔고 그 위에 원본을 놓습니다 */
      if (iw / ih < IW / L.photoH) {
        var cs = Math.max(IW / iw, L.photoH / ih);
        var cw = iw * cs, ch = ih * cs;
        var canBlur = false;
        try { canBlur = typeof ctx.filter === 'string'; } catch (e) { canBlur = false; }
        ctx.globalAlpha = 0.6;
        if (canBlur) { try { ctx.filter = 'blur(24px)'; } catch (e) {} }
        ctx.drawImage(photo, P + (IW - cw) / 2, L.photoTop + (L.photoH - ch) / 2, cw, ch);
        if (canBlur) { try { ctx.filter = 'none'; } catch (e) {} }
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(255,251,244,.32)';
        ctx.fillRect(P, L.photoTop, IW, L.photoH);
      }
      ctx.drawImage(photo, P + (IW - dw) / 2, L.photoTop + (L.photoH - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      drawCardPlaceholder(ctx, P, L.photoTop, IW, L.photoH,
        (g && g.photo_path) ? '사진을 불러오지 못했어요' : '사진을 넣으면 여기에 크게 보여요');
    }
    ctx.save();
    cardRoundRect(ctx, P, L.photoTop, IW, L.photoH, 30);
    ctx.strokeStyle = CARD.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    /* 자세한 위치 박스 */
    var locX = P, locY = L.locTop, locW = IW;
    ctx.save();
    cardRoundRect(ctx, locX, locY, locW, L.locH, 30);
    var lg = ctx.createLinearGradient(0, locY, 0, locY + L.locH);
    lg.addColorStop(0, '#FFF3D6');
    lg.addColorStop(1, '#FFF9EC');
    ctx.fillStyle = lg;
    ctx.fill();
    ctx.strokeStyle = CARD.butterLine;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    /* 핀 아이콘 */
    var px = locX + 34, py = locY + 40;
    ctx.fillStyle = CARD.accent;
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px - 7.5, py + 6);
    ctx.lineTo(px + 7.5, py + 6);
    ctx.lineTo(px, py + 22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFF9EC';
    ctx.beginPath();
    ctx.arc(px, py, 3.4, 0, Math.PI * 2);
    ctx.fill();
    /* 제목 */
    ctx.font = cardFont(32, 'd');
    ctx.fillStyle = CARD.accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('자세한 위치', px + 26, py);
    /* 본문 */
    var bodyTop = locY + 34 + 30 + 16;
    if (L.detailLines.length) {
      ctx.font = cardFont(38, 'd');
      ctx.fillStyle = CARD.ink;
      ctx.textBaseline = 'top';
      L.detailLines.forEach(function (line, i) {
        ctx.fillText(line, locX + 34, bodyTop + i * 54);
      });
    } else {
      ctx.font = cardFont(31, 'b');
      ctx.fillStyle = CARD.mute;
      ctx.textBaseline = 'top';
      ctx.fillText('아직 자세한 위치를 안 적었어요', locX + 34, bodyTop + 8);
    }
    ctx.restore();

    /* 아래 — 등록한 사람 · 우리 집 물건 지도 */
    ctx.save();
    var dotColor = MEMBER_DOTS[Math.max(0, byColorOf(it)) % MEMBER_DOTS.length];
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(P + 9, L.footTop + 12, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = cardFont(31, 'b');
    ctx.fillStyle = CARD.sub;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(byNameOf(it), P + 30, L.footTop + 13, IW * 0.55);
    ctx.font = cardFont(25, 'b');
    ctx.fillStyle = CARD.mute;
    ctx.textAlign = 'right';
    ctx.fillText('찾아줘 · 우리 집 물건 지도', W - P, L.footTop + 13);
    ctx.restore();
  }
  function loadCardImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('photo_load')); };
      img.src = src;
    });
  }
  function cardImageFromBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo_decode')); };
      img.src = url;
    });
  }
  /* 사진은 fetch(CORS) → Blob 으로 받아 캔버스가 오염되지 않게 (실패하면 사진 없이 깔끔하게) */
  async function loadCardPhoto(src) {
    if (!src) return null;
    if (/^data:/i.test(src)) {
      try { return await cardImageFromBlob(await (await fetch(src)).blob()); } catch (e) { return null; }
    }
    try {
      var res = await fetch(src, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
      if (res && res.ok) {
        var blob = await res.blob();
        if (blob && blob.size) return await cardImageFromBlob(blob);
      }
    } catch (e) { /* CORS 가 막힌 저장소 — 아래 crossOrigin 시도로 */ }
    try { return await loadCardImage(src); } catch (e) { return null; }
  }
  function ensureCardFont() {
    if (!(document.fonts && document.fonts.load)) return Promise.resolve();
    return Promise.all([
      document.fonts.load('400 60px Jua', '찾아줘 물건 자세한 위치'),
      document.fonts.load('700 31px Jua', '찾아줘')
    ]).catch(function () {}).then(function () {
      return document.fonts.ready ? document.fonts.ready.catch(function () {}) : null;
    });
  }
  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      function fromDataUrl() {
        try {
          var d = canvas.toDataURL(type, quality);
          var bin = atob(String(d).split(',')[1] || '');
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          if (!arr.length) { reject(new Error('empty')); return; }
          resolve(new Blob([arr], { type: type }));
        } catch (e) { reject(e); }
      }
      if (canvas.toBlob) {
        try {
          canvas.toBlob(function (b) { if (b && b.size) resolve(b); else reject(new Error('empty')); }, type, quality);
          return;
        } catch (e) { /* 아래 dataURL 로 */ }
      }
      fromDataUrl();
    });
  }
  function drawCardCanvas(it, g, photo) {
    var L = cardLayout(it, g, photo);
    var canvas = document.createElement('canvas');
    canvas.width = CARD_W * CARD_SCALE;
    canvas.height = L.height * CARD_SCALE;
    var ctx = canvas.getContext('2d');
    ctx.scale(CARD_SCALE, CARD_SCALE);
    drawCard(ctx, it, g, photo, L);
    return { canvas: canvas, layout: L };
  }
  async function renderDetailShareCard(it, g) {
    await ensureCardFont();
    var photo = await loadCardPhoto(g.photo_path ? photoUrl(g.photo_path) : '');
    var made = drawCardCanvas(it, g, photo);
    try {
      return await canvasToBlob(made.canvas, 'image/png');
    } catch (e) {
      if (!photo) throw e;
      /* 사진이 캔버스를 오염시킨 경우 — 사진 빼고 다시 (절대 깨진 파일을 보내지 않음) */
      var safe = drawCardCanvas(it, g, null);
      return await canvasToBlob(safe.canvas, 'image/png');
    }
  }
  function shareCardKey(it, g) {
    return [it.id, it.name, g.room_id, g.detail || '', g.photo_path || ''].join('|');
  }
  function safeShareName(name) {
    var s = String(name || '').replace(/[\\/:*?"<>|\r\n\t]/g, ' ').replace(/\s+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
    return '찾아줘-' + (s || '물건') + '.png';
  }
  /* 상세를 열어 둔 동안 미리 만들어 두면, 누르는 순간 바로 공유 시트가 뜬다 */
  function prebuildShareCard() {
    var now = detailNow();
    if (!now) return;
    var key = shareCardKey(now.item, now.group);
    if (shareCardCache[key] || shareCardPending[key]) return;
    shareCardPending[key] = renderDetailShareCard(now.item, now.group).then(function (blob) {
      shareCardCache[key] = { blob: blob, at: Date.now() };
      return blob;
    }).catch(function () { return null; }).then(function (blob) {
      delete shareCardPending[key];
      return blob;
    });
  }
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || '');
        var i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : s);
      };
      fr.onerror = function () { reject(fr.error || new Error('read_failed')); };
      fr.readAsDataURL(blob);
    });
  }
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    try { a.click(); } catch (e) {}
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }
  async function shareItemDetail(item) {
    if (detailSharing) return;              /* 두 번 눌러도 공유 시트는 한 번만 */
    detailSharing = true;
    try { await shareItemDetailOnce(item); }
    finally { detailSharing = false; }
  }
  async function shareItemDetailOnce(item) {
    var now = detailNow();
    if (!now) return;
    var it = item || now.item;
    var g = now.group;
    var title = '[찾아줘] ' + it.name;
    var text = detailShareText(it, g);
    var key = shareCardKey(it, g);
    var cached = shareCardCache[key];
    var blob = cached && Date.now() - cached.at < 3 * 60 * 1000 ? cached.blob : null;
    if (!blob && shareCardPending[key]) blob = await shareCardPending[key];
    if (!blob) {
      showToast('카톡에 보낼 카드 만드는 중…');
      try {
        blob = await renderDetailShareCard(it, g);
        shareCardCache[key] = { blob: blob, at: Date.now() };
      } catch (e) { blob = null; }
    }
    var filename = safeShareName(it.name);
    var file = null;
    if (blob) {
      try { file = new File([blob], filename, { type: blob.type || 'image/png' }); } catch (e) { file = null; }
    }

    /* 1) 설치된 안드로이드 앱 — 사진 + 문구를 한 번에 (FindmeShare 플러그인) */
    var Card = plugin('FindmeShare');
    if (isNative() && Card && Card.shareCard && blob) {
      try {
        var b64 = await blobToBase64(blob);
        await Card.shareCard({ base64: b64, filename: filename, mimeType: blob.type || 'image/png', title: title, text: text, dialogTitle: '위치 안내 보내기' });
        return;
      } catch (e) { if (isShareCancel(e)) return; }
    }
    /* 2) 예전 빌드의 설치 앱 — 문구만 */
    var Share = plugin('Share');
    if (isNative() && Share && Share.share) {
      try { await Share.share({ title: title, text: text, dialogTitle: '위치 안내 보내기' }); return; }
      catch (e) { if (isShareCancel(e)) return; }
    }
    /* 3) 모바일 브라우저 — 카드 사진까지 함께 */
    if (file && navigator.share && navigator.canShare) {
      var can = false;
      try { can = navigator.canShare({ files: [file] }); } catch (e) { can = false; }
      if (can) {
        try { await navigator.share({ files: [file], title: title, text: text }); return; }
        catch (e) { if (isShareCancel(e)) return; }
      }
    }
    /* 4) 사진 공유가 안 되는 브라우저 — 문구만 */
    if (navigator.share) {
      try { await navigator.share({ title: title, text: text }); return; }
      catch (e) { if (isShareCancel(e)) return; }
    }
    /* 5) 공유를 아예 쓸 수 없을 때 — 카드 저장 + 문구 복사 */
    if (blob) {
      downloadBlob(blob, filename);
      await copyDetailShare(text, true);
      showToast('카드 사진을 저장하고 위치 문구를 복사했어요. 카톡에서 사진으로 보내 주세요!');
      return;
    }
    await copyDetailShare(text);
  }

  /* ---- 사진 크게 보기 (라이트박스) ---- */
  var zoomWrap = $('#zoomWrap'), zoomImg = $('#zoomImg'), zoomOpen = false;

  function openZoom(src, alt) {
    if (!zoomWrap || !zoomImg || !src) return;
    zoomImg.src = src;
    zoomImg.alt = alt || '물건 사진 크게 보기';
    zoomWrap.hidden = false;
    zoomOpen = true;
    document.body.classList.add('lock');
  }

  function closeZoom() {
    if (!zoomWrap || !zoomOpen) return;
    zoomOpen = false;
    zoomWrap.hidden = true;
    zoomImg.removeAttribute('src');
    if (!openCount) document.body.classList.remove('lock');
  }

  function closeDetail(instant) {
    if (!detailOpen && !instant) return;
    detailOpen = false;
    closeSheetEl(detailWrap);
    if (instant) { detailWrap.hidden = true; }
  }

  /* ================================================================= 폼 시트 */
  var sheetWrap = $('#sheetWrap'), form = $('#sheetForm');
  var sheetOpen = false;
  var editGroup = null;
  var pickRoom = '';
  var photoPath = '';       // Storage 에 이미 있는 사진
  var photoLocal = '';      // 방금 고른 사진(아직 업로드 전, dataURL)
  var photoRemoved = false;

  function buildRoomPick() {
    var el = $('#roomPick');
    if (!el) return;
    el.innerHTML = rooms.map(function (r) {
      return '<button type="button" class="rpick' + (r.id === pickRoom ? ' on' : '') + '" data-pick="' + esc(r.id) + '">' + esc(r.name) + '</button>';
    }).join('');
  }

  function clearPhotoInputs() {
    var g = $('#fPhoto'), c = $('#fPhotoCam');
    if (g) g.value = '';
    if (c) c.value = '';
  }

  /* 사진 선택(앨범) · AI 촬영(카메라) — 두 버튼 모두 같은 업로드 · AI 인식 흐름 */
  function handlePhotoPick(input) {
    var f = input.files && input.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { showToast('사진 파일만 넣을 수 있어요'); return; }
    var other = document.getElementById(input.id === 'fPhotoCam' ? 'fPhoto' : 'fPhotoCam');
    if (other) { try { other.value = ''; } catch (e) {} }
    showToast('사진 줄이는 중…');
    compressImage(f, 1280, function (dataUrl) {
      if (!dataUrl) { showToast('사진을 읽지 못했어요. 다른 사진으로 해보세요.'); return; }
      photoLocal = dataUrl;
      photoRemoved = false;
      setPhotoPreview();
      showToast('사진 넣었어요');
      runAi(f);
    });
  }

  function setPhotoPreview() {
    var prev = $('#photoPrev'), img = $('#photoImg');
    var src = photoLocal || (photoPath ? photoUrl(photoPath) : '');
    if (src) {
      img.src = src;
      prev.hidden = false;
    } else {
      img.removeAttribute('src');
      prev.hidden = true;
    }
  }

  function detailSegs(v) { return String(v || '').split('·').map(function (x) { return x.trim(); }).filter(Boolean); }
  function buildQuick() {
    var segs = detailSegs($('#fDetail').value);
    $('#qChips').innerHTML = QUICK.map(function (c) {
      var on = segs.indexOf(c) >= 0;
      return '<button type="button" class="qc' + (on ? ' on' : '') + '" data-qc="' + esc(c) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(c) + '</button>';
    }).join('');
  }

  function resetAi() {
    $('#aiPanel').hidden = true;
    $('#aiCandidates').innerHTML = '';
    aiStatus('사진에서 읽은 후보예요');
  }

  function openSheetNew(roomId, prefill) {
    editGroup = null;
    pickRoom = roomId || selected || (rooms[0] || {}).id || '';
    $('#sheetTitle').textContent = '새 물건 등록';
    $('#fName').value = prefill || '';
    $('#fDetail').value = '';
    $('#fItems').value = '';
    $('#fName').classList.remove('bad');
    $('#errName').hidden = true;
    photoPath = ''; photoLocal = ''; photoRemoved = false;
    clearPhotoInputs();
    setPhotoPreview();
    $('#sheetFoot').hidden = false;
    $('#saveBtn').textContent = '저장하기';
    $('#saveBtn').disabled = false;
    resetAi();
    buildRoomPick();
    buildQuick();
    openSheetEl(sheetWrap);
    sheetOpen = true;
  }

  function openSheetEdit(group) {
    editGroup = group;
    var first = group.items[0] || {};
    pickRoom = group.room_id;
    $('#sheetTitle').textContent = '물건 수정';
    $('#fName').value = first.name || '';
    $('#fDetail').value = group.detail || '';
    $('#fItems').value = group.items.slice(1).map(function (it) { return it.name; }).join(', ');
    $('#fName').classList.remove('bad');
    $('#errName').hidden = true;
    photoPath = group.photo_path || '';
    photoLocal = ''; photoRemoved = false;
    clearPhotoInputs();
    setPhotoPreview();
    $('#sheetFoot').hidden = false;
    $('#saveBtn').textContent = '수정 완료';
    $('#saveBtn').disabled = false;
    resetAi();
    buildRoomPick();
    buildQuick();
    openSheetEl(sheetWrap);
    sheetOpen = true;
  }

  function closeSheet() {
    if (!sheetOpen) return;
    if (voice.mode === 'add') voiceStop();
    sheetOpen = false;
    closeSheetEl(sheetWrap);
    editGroup = null;
    photoLocal = '';
    photoPath = '';
  }

  async function saveItem() {
    var wasEdit = !!editGroup;
    var name = cleanName($('#fName').value);
    if (!name) {
      $('#fName').classList.add('bad');
      $('#errName').hidden = false;
      $('#fName').focus();
      setTimeout(function () { $('#fName').classList.remove('bad'); }, 400);
      return;
    }
    $('#errName').hidden = true;

    var extras = $('#fItems').value.split(',').map(cleanName).filter(Boolean);
    var names = [name].concat(extras).filter(function (v, i, arr) {
      return v && arr.indexOf(v) === i;
    });
    var detail = cleanName($('#fDetail').value);
    var room = pickRoom || (rooms[0] || {}).id;
    var myName = (me && me.display_name) || suggestName() || '가족';
    var myColor = me && typeof me.color_index === 'number' ? me.color_index : 0;

    var btn = $('#saveBtn');
    btn.disabled = true;
    btn.textContent = '저장 중…';

    var newPath = null;
    var saved = false;
    try {
      var path = photoPath;
      if (photoLocal) {
        newPath = await uploadPhoto(photoLocal);
        path = newPath;
      } else if (photoRemoved) {
        path = '';
      }

      if (editGroup) {
        var pool = editGroup.items.slice();
        var used = {};
        for (var i = 0; i < names.length; i++) {
          var nm = names[i];
          var match = null;
          for (var j = 0; j < pool.length; j++) {
            if (!used[pool[j].id] && pool[j].name === nm) { match = pool[j]; break; }
          }
          if (match) {
            used[match.id] = 1;
            var changed = match.room_id !== room || (match.detail || '') !== detail || (match.photo_path || '') !== path;
            if (changed) {
              var up = await sb.from('findme_items').update({ room_id: room, detail: detail, photo_path: path || null }).eq('id', match.id);
              dbErr(up);
            }
          } else {
            var insRow = await sb.from('findme_items').insert({
              house_id: house.id,
              room_id: room,
              name: nm,
              detail: detail,
              photo_path: path || null,
              created_by_user_id: user.id,
              created_by_name: myName,
              created_by_color: myColor
            });
            dbErr(insRow);
          }
        }
        var leftovers = pool.filter(function (p) { return !used[p.id]; });
        if (leftovers.length) {
          var del = await sb.from('findme_items').delete().in('id', leftovers.map(function (l) { return l.id; }));
          dbErr(del);
        }
        var oldPath = editGroup.photo_path || '';
        if (oldPath && oldPath !== path) await deletePhoto(oldPath);
      } else {
        var rows = names.map(function (nm) {
          return {
            house_id: house.id,
            room_id: room,
            name: nm,
            detail: detail,
            photo_path: path || null,
            created_by_user_id: user.id,
            created_by_name: myName,
            created_by_color: myColor
          };
        });
        var ins = await sb.from('findme_items').insert(rows);
        dbErr(ins);
      }
      saved = true;

      await loadHouseData();
      selected = room;
      var qElS = $('#q'); if (qElS) qElS.value = '';
      q = ''; qRaw = ''; var cqS = $('#clearQ'); if (cqS) cqS.hidden = true;
      renderHouse();
      render();
      closeSheet();
      happy();
      showToast(wasEdit ? '고쳤어요' : '물건을 등록했어요');
      hideLoadError();
    } catch (e) {
      if (newPath && !saved) await deletePhoto(newPath);
      showToast(errText(e));
    } finally {
      btn.disabled = false;
      btn.textContent = wasEdit ? '수정 완료' : '저장하기';
    }
  }

  async function deleteGroup(group) {
    if (!group) return;
    try {
      var del = await sb.from('findme_items').delete().in('id', group.items.map(function (it) { return it.id; }));
      dbErr(del);
      if (group.photo_path) await deletePhoto(group.photo_path);
      await loadHouseData();
      if (!roomById(selected)) selected = (rooms[0] || {}).id || '';
      renderHouse();
      render();
      closeSheet();
      if (detailOpen) closeDetail(true);
      showToast('물건을 지웠어요');
    } catch (e) {
      showToast(errText(e));
    }
  }

  /* ============================================================== AI 사진 인식 */
  var AI_MAX_SIDE = 1024;

  function aiEndpoint() {
    var base = String(CFG.SUPABASE_URL || '').replace(/\/+$/, '');
    return base ? base + '/functions/v1/' + (CFG.AI_FUNCTION || 'identify-findme-item') : '';
  }

  function aiStatus(text, isError) {
    $('#aiHeadText').textContent = text;
    $('#aiHeadText').style.color = isError ? 'var(--accent-deep)' : '';
  }

  async function runAi(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || 'image/')) {
      aiStatus('사진 파일만 읽을 수 있어요. JPG · PNG 사진으로 다시 시도해 주세요.', true);
      return;
    }
    var panel = $('#aiPanel');
    panel.hidden = false;
    $('#aiCandidates').innerHTML = '';
    aiStatus('사진을 줄이는 중이에요…');
    setTimeout(function () { try { panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {} }, 80);

    var dataUrl = await new Promise(function (resolve) { compressImage(file, AI_MAX_SIDE, resolve); });
    if (!dataUrl) { aiStatus('사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.', true); return; }

    var endpoint = aiEndpoint();
    if (!endpoint) { aiStatus('AI 서버 주소가 설정되지 않았어요. 직접 입력해 주세요.', true); return; }

    var sess = await sb.auth.getSession();
    var token = (sess && sess.data && sess.data.session && sess.data.session.access_token) || '';
    if (!token) { aiStatus('로그인 세션이 만료됐어요. 다시 로그인해 주세요.', true); return; }

    aiStatus('사진 속 물건과 자리를 읽고 있어요…');

    var res = null;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
          apikey: CFG.SUPABASE_PUBLISHABLE_KEY || ''
        },
        body: JSON.stringify({
          imageBase64: String(dataUrl).split(',')[1] || '',
          mimeType: 'image/jpeg',
          rooms: rooms.map(function (r) { return { id: r.id, name: r.name }; }),
          itemNames: items.slice(0, 120).map(function (it) { return it.name; })
        })
      });
    } catch (e) {
      aiStatus('AI 서버에 연결하지 못했어요. 직접 입력해 주세요.', true);
      return;
    }

    if (res.status === 404 || res.status >= 500) {
      aiStatus('AI 인식 서버가 아직 연결되지 않았어요. 직접 입력해 주세요.', true);
      return;
    }
    if (res.status === 401 || res.status === 403) {
      aiStatus('로그인 세션이 만료됐어요. 다시 로그인해 주세요.', true);
      return;
    }

    var payload = null;
    try { payload = await res.json(); } catch (e) { payload = null; }
    if (!res.ok) {
      var msg = (payload && (payload.error || payload.message)) || ('AI 인식에 실패했어요 (HTTP ' + res.status + '). 직접 입력해 주세요.');
      aiStatus(String(msg), true);
      return;
    }

    var guesses = (payload && (payload.guesses || payload.candidates)) || [];
    if (!guesses.length) {
      aiStatus('사진에서 물건을 찾지 못했어요. 직접 입력해 주세요.', true);
      return;
    }
    aiStatus('사진에서 읽은 후보예요. 맞는 것을 누르면 아래에 채워 드려요.');
    $('#aiCandidates').innerHTML = guesses.slice(0, 3).map(function (g, i) {
      var names = (g.names && g.names.length ? g.names : [g.name]).filter(Boolean).join(' · ');
      var roomTxt = g.room_name || '';
      return '<button type="button" class="aimrow aicand" data-ai="' + i + '">'
        + '<span>후보 ' + (i + 1) + '</span>'
        + '<b>' + esc(names || '이름 없음')
          + (g.detail ? '<em>' + esc(g.detail) + '</em>' : '')
          + (roomTxt ? '<em class="airoom">📍 ' + esc(roomTxt) + '</em>' : '')
        + '</b></button>';
    }).join('');
    aiCandidateCache = guesses.slice(0, 3);
  }

  var aiCandidateCache = [];

  function applyAiCandidate(c) {
    if (!c) return;
    var names = (c.names && c.names.length ? c.names : [c.name]).filter(Boolean);
    if (names.length) {
      $('#fName').value = names[0];
      $('#fItems').value = names.slice(1).join(', ');
      $('#fName').classList.remove('bad');
      $('#errName').hidden = true;
    }
    if (c.detail) { $('#fDetail').value = c.detail; buildQuick(); }
    if (c.room_id && roomById(c.room_id)) { pickRoom = c.room_id; buildRoomPick(); }
    else if (c.room_name) {
      var target = null;
      rooms.forEach(function (r) { if (norm(r.name) === norm(c.room_name)) target = r; });
      if (target) { pickRoom = target.id; buildRoomPick(); }
    }
    showToast('사진에서 읽은 내용을 채웠어요 · 확인하고 저장해 주세요');
  }

  /* =============================================================== 가족 시트 */
  var famWrap = $('#famWrap');
  var famOpen = false;
  var editingMe = false, pickColor = false, addingHouse = false;

  function openFam() {
    editingMe = false; pickColor = false; pickChar = false; addingHouse = false;
    renderFam();
    openSheetEl(famWrap);
    famOpen = true;
  }
  function closeFam() {
    if (!famOpen) return;
    famOpen = false;
    closeSheetEl(famWrap);
  }

  function renderFam() {
    if (!house) return;
    var countsByUser = {};
    items.forEach(function (it) {
      var k = it.created_by_user_id || '';
      countsByUser[k] = (countsByUser[k] || 0) + 1;
    });
    $('#famStats').textContent = '등록된 물건 ' + items.length + '개 · 가족 ' + members.length + '명 · ' + house.name;
    $('#invCode').textContent = house.invite_code || '-';
    $('#invMsg').innerHTML = '우리 집 물건 찾기 앱 <b>찾아줘</b> 초대 코드는 <b>' + esc(house.invite_code || '') + '</b> 야. 앱에서 이 코드를 입력하면 같이 써!';

    var sw = '';
    if (houses.length > 1) {
      sw = '<p class="seclabel">내가 속한 우리 집 <span class="rmeta">눌러서 바꿔요</span></p><div class="hlist">'
        + houses.map(function (h) {
          return '<button type="button" class="hrow' + (h.id === house.id ? ' on' : '') + '" data-house="' + esc(h.id) + '">'
            + '<span class="hname">' + esc(h.name) + '</span>'
            + '<span class="hcnt">' + esc(h.invite_code) + '</span></button>';
        }).join('') + '</div>';
    }
    $('#houseSwitch').innerHTML = sw;

    var html = '';
    members.forEach(function (m) {
      var c = typeof m.color_index === 'number' ? m.color_index : 0;
      var mine = user && m.user_id === user.id;
      var cnt = countsByUser[m.user_id] || 0;
      if (mine && editingMe) {
        html += '<div class="mrow edit"><span class="mava mc' + c + '">' + esc(initialOf(m.display_name)) + '</span>'
          + '<input class="minput" id="mRenInput" maxlength="12" value="' + esc(m.display_name) + '" placeholder="집에서 부르는 호칭 (예: 엄마, 유안)" aria-label="집에서 부르는 호칭" />'
          + '<button type="button" class="mok" data-ren-ok="1">저장</button>'
          + '<button type="button" class="mcan" data-ren-cancel="1">취소</button></div>';
        return;
      }
      html += '<div class="mrow' + (mine ? ' on' : '') + '">'
        + '<span class="mava mc' + c + '">' + esc(initialOf(m.display_name)) + '</span>'
        + '<span class="mname">' + esc(m.display_name) + (mine ? '<i class="mme">나</i>' : '') + '</span>'
        + '<span class="mcnt">' + cnt + '개 등록</span>'
        + (mine
          ? '<button type="button" class="mcol" data-color="1" aria-label="내 색 바꾸기" aria-pressed="' + (pickColor ? 'true' : 'false') + '"><i class="mdot mc' + c + '" aria-hidden="true"></i></button>'
            + '<button type="button" class="mpenc" data-ren="1" aria-label="내 호칭 바꾸기">✎</button>'
          : '<span class="mdot mc' + c + '" aria-hidden="true" style="margin-left:4px"></span>')
        + '</div>';
      if (mine && pickColor) {
        var sws = '';
        for (var k = 0; k < MEMBER_COLORS; k++) {
          sws += '<button type="button" class="sw mc' + k + (k === c ? ' on' : '') + '" data-setcolor="' + k + '" aria-label="색 ' + (k + 1) + '" aria-pressed="' + (k === c ? 'true' : 'false') + '"></button>';
        }
        html += '<div class="msw" role="group" aria-label="내 색 고르기">' + sws + '</div>';
      }
    });
    $('#memberList').innerHTML = html;

    if (addingHouse) {
      $('#addHouseBox').innerHTML = '<p class="seclabel">다른 우리 집</p>'
        + '<div class="obcard" style="margin-bottom:14px">'
        + '<div class="field"><label for="famHouseName">새 우리 집 만들기</label><input class="inp" id="famHouseName" maxlength="20" placeholder="예) 본가, 언니네 집" /></div>'
        + '<button type="button" class="btn" id="famCreateHouse" style="width:100%">이 이름으로 만들기</button>'
        + '<div class="divider">또는</div>'
        + '<div class="field"><label for="famCode">초대 코드로 들어가기</label><input class="inp" id="famCode" maxlength="12" placeholder="JIP-1234" autocapitalize="characters" /></div>'
        + '<button type="button" class="btn" id="famJoinHouse" style="width:100%">이 코드로 들어가기</button>'
        + '<p class="fnote" style="margin-top:10px;text-align:center"><a href="#" data-addhouse-cancel="1" style="color:var(--ink-sub);text-decoration:underline">닫기</a></p>'
        + '</div>';
    } else {
      $('#addHouseBox').innerHTML = '<button type="button" class="setrow" data-addhouse="1">'
        + '<span class="sico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>'
        + '<span class="stx"><b>다른 우리 집 만들기 · 들어가기</b><span>본가·언니네 집처럼 집이 여러 개일 때</span></span><span class="sgo">›</span></button>';
    }
  }

  async function saveMyName(name) {
    name = cleanName(name);
    if (!name) { showToast('이름을 적어 주세요'); return; }
    if (!me) return;
    try {
      var up = await sb.from('house_members').update({ display_name: name }).eq('house_id', house.id).eq('user_id', user.id);
      dbErr(up);
      var up2 = await sb.from('findme_items').update({ created_by_name: name }).eq('house_id', house.id).eq('created_by_user_id', user.id);
      dbErr(up2);
      await loadHouseData();
      renderHousePill();
      renderHouse();
      render();
      if (famOpen) renderFam();
      if (setOpen) renderSettings();
      showToast('이름을 바꿨어요');
    } catch (e) { showToast(errText(e)); }
  }

  async function saveMyColor(ci) {
    if (!me) return;
    try {
      var up = await sb.from('house_members').update({ color_index: ci }).eq('house_id', house.id).eq('user_id', user.id);
      dbErr(up);
      var up2 = await sb.from('findme_items').update({ created_by_color: ci }).eq('house_id', house.id).eq('created_by_user_id', user.id);
      dbErr(up2);
      pickColor = false;
      await loadHouseData();
      renderHousePill();
      renderHouse();
      render();
      if (famOpen) renderFam();
      showToast('내 색을 바꿨어요');
    } catch (e) { showToast(errText(e)); }
  }

  /* ================================================================ 방 편집 */
  var roomWrap = $('#roomWrap');
  var roomOpen = false;
  var roomSaveT = {};

  function openRoomSheet() {
    renderRoomList();
    openSheetEl(roomWrap);
    roomOpen = true;
  }
  function closeRoomSheet() {
    if (!roomOpen) return;
    roomOpen = false;
    closeSheetEl(roomWrap);
  }
  function roomItemCount(id) {
    return items.filter(function (it) { return it.room_id === id; }).length;
  }

  function renderRoomList() {
    var html = '';
    rooms.forEach(function (r) {
      html += '<div class="erow">'
        + '<span class="eico">' + glyph(r.id) + '</span>'
        + '<input class="minput" data-room-name="' + esc(r.id) + '" maxlength="10" value="' + esc(r.name) + '" aria-label="방 이름" />'
        + (rooms.length > 1
          ? '<button type="button" class="edel" data-room-del="' + esc(r.id) + '" aria-label="' + esc(r.name) + ' 방 지우기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7"/><path d="M6.5 7l.8 12.1A1.5 1.5 0 0 0 8.8 20.5h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7"/><path d="M10.5 11v6M13.5 11v6"/></svg></button>'
          : '')
        + '</div>';
    });
    $('#roomList').innerHTML = html;
    $('#roomAdd').hidden = rooms.length >= 12;
  }

  async function renameRoom(id, name) {
    try {
      var up = await sb.from('house_rooms').update({ name: name }).eq('id', id);
      dbErr(up);
      var r = roomById(id);
      if (r) r.name = name;
      renderHouse();
      render();
    } catch (e) { showToast(errText(e)); }
  }

  async function deleteRoom(id) {
    if (rooms.length <= 1) { showToast('방은 최소 하나는 있어야 해요'); return; }
    var idx = rooms.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return;
    var removed = rooms[idx];
    var nb = rooms[idx === rooms.length - 1 ? idx - 1 : idx + 1] || rooms[0];
    var cnt = roomItemCount(id);
    try {
      /* 방 안의 물건까지 함께 지운다 (room_id 는 on delete set null 이라 방만 지우면 물건이 남는다) */
      if (cnt > 0) {
        var paths = items.filter(function (it) { return it.room_id === id && it.photo_path; })
          .map(function (it) { return it.photo_path; });
        var delItems = await sb.from('findme_items').delete().eq('house_id', house.id).eq('room_id', id);
        dbErr(delItems);
        for (var pi = 0; pi < paths.length; pi++) await deletePhoto(paths[pi]);
      }
      var del = await sb.from('house_rooms').delete().eq('id', id);
      dbErr(del);
      await loadHouseData();
      if (selected === id || !roomById(selected)) selected = (nb && roomById(nb.id)) ? nb.id : (rooms[0] ? rooms[0].id : '');
      renderRoomList(); renderHouse(); render();
      showToast(cnt > 0 ? ('‘' + removed.name + '’ 방과 물건 ' + cnt + '개를 지웠어요') : ('‘' + removed.name + '’ 방을 지웠어요'));
    } catch (e) { showToast(errText(e)); }
  }

  async function addRoom() {
    if (rooms.length >= 12) { showToast('방은 12개까지 만들 수 있어요'); return; }
    var maxN = 0;
    rooms.forEach(function (r) { var m = /^방\s*(\d+)$/.exec(r.name); if (m) maxN = Math.max(maxN, parseInt(m[1], 10)); });
    var nm = '방' + (maxN + 1);
    var sortOrder = rooms.reduce(function (n, r) { return Math.max(n, r.sort_order || 0); }, 0) + 1;
    try {
      var ins = await sb.from('house_rooms').insert({ house_id: house.id, name: nm, sort_order: sortOrder });
      dbErr(ins);
      await loadHouseData();
      renderRoomList(); renderHouse(); render();
      var inp = $('#roomList [data-room-name]');
      showToast('방을 더했어요 · 이름을 바꿔 보세요');
    } catch (e) { showToast(errText(e)); }
  }

  /* ================================================================== 설정 */
  var setWrap = $('#setWrap');
  var setOpen = false;

  function openSettings() {
    renderSettings();
    openSheetEl(setWrap);
    setOpen = true;
  }
  function closeSettings() {
    if (!setOpen) return;
    setOpen = false;
    $('#delAcctConfirm').hidden = true;
    closeSheetEl(setWrap);
  }
  function renderSettings() {
    var name = (me && me.display_name) || suggestName() || '가족';
    var c = me && typeof me.color_index === 'number' ? me.color_index : 0;
    $('#setName').textContent = name;
    $('#setEmail').textContent = (user && user.email) || '';
    var ava = $('#setAva');
    ava.className = 'meavatar mc' + c;
    ava.textContent = initialOf(name);
    var inp = $('#setNameInput');
    if (inp && document.activeElement !== inp) inp.value = name;
    $('#setVersion').textContent = (CFG.APP_VERSION || '1.0.0') + ' · ' + (isNative() ? 'Android' : 'Web');
  }

  function openLegal(kind) {
    var rel = kind === 'privacy' ? (CFG.PRIVACY_URL || 'legal/privacy-policy.html') : (CFG.TERMS_URL || 'legal/terms-of-service.html');
    var hosted = (CFG.SITE_URL || '') + (kind === 'privacy' ? 'privacy-policy.html' : 'terms-of-service.html');
    var Browser = plugin('Browser');
    if (isNative() && Browser) {
      Browser.open({ url: hosted, presentationStyle: 'popover' });
      return;
    }
    window.open(rel, '_blank');
  }

  /* ================================================================== 눈 */
  var badge = $('#eyeBadge'), eyeL = $('.eyeL'), eyeR = $('.eyeR');
  var wanderT = null, blinkT = null, focusing = false, happyT = null, eyesStarted = false;

  function look(px, py) {
    if (!badge) return;
    badge.style.setProperty('--px', px + 'px');
    badge.style.setProperty('--py', py + 'px');
  }
  function scheduleWander() {
    clearTimeout(wanderT);
    if (focusing) return;
    wanderT = setTimeout(function () {
      if (!focusing) {
        var xs = [-3, -1.5, 0, 1.5, 3], ys = [-1.5, 0, 1.5];
        look(xs[Math.floor(Math.random() * xs.length)], ys[Math.floor(Math.random() * ys.length)]);
      }
      scheduleWander();
    }, 1900 + Math.random() * 1900);
  }
  function scheduleBlink() {
    clearTimeout(blinkT);
    blinkT = setTimeout(function () {
      if (eyeL) {
        eyeL.classList.add('blink');
        setTimeout(function () { eyeL.classList.remove('blink'); }, 240);
      }
      if (Math.random() < 0.4 && eyeR) {
        setTimeout(function () { eyeR.classList.add('blink'); setTimeout(function () { eyeR.classList.remove('blink'); }, 240); }, 260);
      }
      scheduleBlink();
    }, 2600 + Math.random() * 3200);
  }
  function happy() {
    if (!badge || !eyeR) return;
    badge.classList.remove('happy');
    void badge.offsetWidth;
    badge.classList.add('happy');
    eyeR.classList.add('wink');
    clearTimeout(happyT);
    happyT = setTimeout(function () { eyeR.classList.remove('wink'); badge.classList.remove('happy'); }, 950);
  }
  function startEyes() {
    if (eyesStarted) return;
    eyesStarted = true;
    scheduleWander();
    scheduleBlink();
  }

  /* ================================================================ 말로 찾기
     음성 인식은 브라우저(SpeechRecognition)가 해 주고, 들은 문장은 여기서
     한국어 말버릇을 걷어 내 '방 · 자세한 위치 · 물건 이름'으로 나눕니다.
     마이크 하나로 세 가지를 합니다.
       · "내 여권 어디 있어?"                 → 찾기 (+ 목소리로 답)
       · "여권은 안방 서랍 두 번째 칸에 있어"   → 등록 (모르는 물건이면 채워서 확인)
       · "여권 거실 서랍으로 옮겼어"           → 위치 바꾸기 */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var SR_MSG = '이 브라우저에서는 음성 인식을 지원하지 않아요. 크롬에서 열어 주세요.';

  /* ------------------------------- 네이티브 음성 인식 (안드로이드 앱 안에서)
     앱(웹뷰)에서는 webkitSpeechRecognition 이 마이크를 열지 못합니다.
     그래서 앱에는 안드로이드 SpeechRecognizer·TextToSpeech 를 감싼 FindmeVoice 플러그인이 들어 있고,
     웹에서는 지금까지처럼 브라우저 음성 인식을 씁니다. */
  function voicePlugin() {
    var p = plugin('FindmeVoice');
    return (p && typeof p.startListening === 'function') ? p : null;
  }

  function nativeErrorCode(e) {
    var c = '';
    try { c = (e && (e.code || (e.error && e.error.code) || e.message)) || ''; }
    catch (x) { c = ''; }
    return String(c || '');
  }

  /* 앱에서 듣기가 실패했을 때 — 조용히 멈추지 않고 #vAnswer 에 한국어로 알려 줍니다 */
  function nativeVoiceError(code) {
    var c = String(code || '');
    var msg;
    if (/permission|denied|not-allowed|not_allowed|insufficient/i.test(c)) {
      msg = '마이크를 쓰려면 권한을 허용해 주셔야 해요. 폰 설정 › 애플리케이션 › 찾아줘 › 권한 에서 마이크를 켜 주세요.';
    } else if (/network|server/i.test(c)) {
      msg = '음성 인식 서버에 연결하지 못했어요. 인터넷을 확인해 주세요.';
    } else if (/busy/i.test(c)) {
      msg = '음성 인식을 마저 하고 있어요. 잠깐 뒤에 다시 말해 주세요.';
    } else if (/not_available|unavailable|unimplemented|not_implemented/i.test(c)) {
      msg = '이 폰에서는 음성 인식을 쓸 수 없어요. ＋ 물건 등록을 눌러 이름을 적어 주세요.';
    } else if (/no_speech|no_match|timeout|speech_timeout|client|audio|stopped/i.test(c)) {
      msg = '잘 안 들렸어요. 한 번 더 말해 주세요.';
    } else {
      msg = '음성 인식을 하지 못했어요. 한 번 더 말해 주세요.';
    }
    showAnswer(msg);
    return msg;
  }
  var VOICE_ADD_HINT = '“아이방 책상 서랍에 연필깎이 넣었어”';

  /* 방 이름 대신 쓸 수 있는 말 (실제 방 이름이 항상 먼저입니다) */
  var ROOM_ALIAS = {
    '안방': ['큰방', '부부방'],
    '아이방': ['애들방', '아이들방', '작은방', '키즈룸'],
    '화장실': ['욕실'],
    '주방': ['부엌', '키친'],
    '창고·베란다': ['창고', '베란다', '다용도실'],
    '펜트리': ['팬트리', '식료품창고']
  };
  /* 말 앞뒤에 붙는 말버릇 */
  var VOICE_HEAD = ['어', '음', '저기', '여기', '이거', '그거', '저거', '좀', '혹시', '그냥', '지금',
    '내', '내가', '제', '제가', '나', '우리', '물건', '찾아줘', '찾아', '알려줘', '보여줘'];
  var VOICE_TAIL = ['어디에있어', '어디에있지', '어디있어', '어디있지', '어딨어', '어디에', '어디',
    '있어요', '있나요', '있는지', '있어', '있지', '있니', '있냐', '있을까', '있다', '갔는지', '갔어', '갔지',
    '뒀는지', '뒀어', '뒀지', '놨어', '놨지', '두었어',
    '찾아줘', '찾아죠', '찾아봐', '찾아', '알려줘', '보여줘',
    '어딨냐', '어딨니', '어디요',
    '줘', '줘요', '주라', '주세요', '줄래', '줄래요', '봐', '봐요', '좀'];
  /* 띄어 쓴 말버릇 — 말끝에 두 단어 이상으로 붙는 것들 (긴 것부터) */
  var VOICE_TAIL_PHRASE = ['어디에 있는지', '어디 있는지', '어디에 있나요', '어디 있나요', '어디에 있어요', '어디 있어요',
    '어디에 있니', '어디 있니', '어디에 있냐', '어디 있냐', '어디에 있지', '어디 있지', '어디에 있어', '어디 있어',
    '어디에 있나', '어디 있나', '어디 있을까', '어디 있던지', '어디에 있던지',
    '찾아 주세요', '찾아 주실래요', '찾아 주실래', '찾아 줄래요', '찾아 줄래', '찾아 주라', '찾아 줘요', '찾아 줘',
    '찾아 봐', '알려 주세요', '알려 주라', '알려 줘요', '알려 줘',
    '보여 주세요', '보여 주라', '보여 줘요', '보여 줘'];
  /* 말 끝에 오는 동작말 (앞에 위치 조사 '에/으로'가 붙어 있으면 같이) */
  var VOICE_VERB = /(?:옮겨\s*놓았어|옮겨\s*놓았|옮겨\s*놨어|옮겨\s*놨|옮겨\s*두었어|옮겨\s*뒀어|옮겨\s*뒀|옮겨놓았어|옮겨놓았|옮겨놨어|옮겨놨|옮겨두었어|옮겨뒀어|옮겨뒀|옮겼어요|옮겼어|옮겼|옮김|옮겨|바꿔\s*놓았어|바꿔\s*놨어|바꿔\s*놨|바꿔놓았어|바꿔놨어|바꿔놨|바꿨어요|바꿨어|바꿈|바꿔|이동시켰어|이동했어요|이동했어|이동|가져갔어요|가져갔어|가져갔|가져감|치웠어요|치웠어|치웠|치움|치워|보냈어요|보냈어|보냈|보냄|보내|넣어\s*놓았어|넣어\s*놓았|넣어\s*놨어|넣어\s*놨|넣어\s*두었어|넣어\s*뒀어|넣어\s*뒀|넣어놓았어|넣어놓았|넣어놨어|넣어놨|넣어뒀어|넣어뒀|넣었어요|넣었어|넣었|넣어|놓았어|놓았|놨어|놨|두었어|두었|뒀어|뒀|보관하고\s*있어|보관했어요|보관했어|보관해|보관|정리해\s*놨어|정리해놨어|정리했어|정리해|정리|있어요|있어|있지|있다|등록해\s*줘|등록해줘|등록|추가해\s*줘|추가해줘|추가|저장해\s*줘|저장해줘|저장|기록해\s*줘|기록해줘|기록|해\s*놨어|해놨어|해\s*줘|해줘|해요)\s*$/;
  /* 자세한 위치에 자주 나오는 가구·자리 이름 (방 이름 없이 말했을 때 이름과 위치를 가르는 데 씀) */
  var LOC_WORDS = ['수납장', '서랍장', '신발장', '옷장', '책장', '냉장고', '화장대', '찬장', '캐비닛',
    '수납', '서랍', '선반', '바구니', '박스', '상자', '가방', '파우치', '케이스', '책상', '탁자',
    '식탁', '침대', '소파', '장롱', '드레스룸', '창고', '베란다', '칸', '위', '안', '밑', '아래',
    '옆', '뒤', '앞', '속', '문', '벽'];
  /* 위치를 바꾸는 말 */
  var MOVE_RE = /옮|바꾸|바꿔|바꿨|바꿈|이동|가져갔|가져가|치웠|치워|보냈|보내/;
  /* 되묻는 말 (찾기) */
  var ASK_RE = /\?|어디|어딨|찾아|알려줘|보여줘|있나요|있니|있을까/;

  /* 들은 말에서 되묻는 말버릇을 걷어 냅니다.  "여권 어디 있지?" → "여권" */
  function cleanVoiceQuery(raw) {
    var s = String(raw || '').replace(/[?!.,~…"'“”‘’·、]/g, ' ').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < 4; i++) {
      var h = s.match(/^(\S+)\s+/);
      if (!h) break;
      var head = h[1].replace(/(?:은|는|이|가|을|를|도|만)$/, '');
      if (VOICE_HEAD.indexOf(head) < 0 && VOICE_HEAD.indexOf(h[1]) < 0) break;
      s = s.slice(h[0].length);
    }
    /* 띄어 쓴 말버릇부터 ("자동차 찾아 줘" → "자동차") */
    for (var k = 0; k < 4; k++) {
      var cut = false;
      for (var p = 0; p < VOICE_TAIL_PHRASE.length; p++) {
        var ph = VOICE_TAIL_PHRASE[p];
        if (s.length > ph.length + 1 && s.slice(-ph.length) === ph) {
          s = s.slice(0, s.length - ph.length).trim();
          cut = true;
          break;
        }
      }
      if (!cut) break;
    }
    for (var j = 0; j < 8; j++) {
      var t = s.match(/(\S+)$/);
      if (!t) break;
      var tok = t[1];
      var bare = tok.replace(/(?:은|는|이|가|을|를|도|만)$/, '');
      if (VOICE_TAIL.indexOf(tok) < 0 && VOICE_TAIL.indexOf(bare) < 0) break;
      s = s.slice(0, s.length - tok.length).trim();
    }
    /* 마지막에 남은 조사 하나 (여권은 → 여권) */
    s = s.replace(/(\S{2,})(?:은|는|을|를|이|가)$/, '$1');
    return s.trim();
  }

  /* 말한 문장에서 실제 방 이름을 찾습니다. 가장 길게 걸린 이름이 이깁니다 (아이방 > 방). */
  function findRoomWord(text, list) {
    var best = null;
    (list || rooms).forEach(function (r) {
      var names = [r.name].concat(String(r.name || '').split(/[·,\/]/));
      var al = ROOM_ALIAS[cleanName(r.name)];
      if (al) names = names.concat(al);
      names.forEach(function (nm) {
        nm = cleanName(nm);
        if (!nm) return;
        var idx = text.indexOf(nm);
        if (idx < 0) return;
        if (!best || nm.length > best.word.length || (nm.length === best.word.length && idx < best.idx)) {
          best = { id: r.id, room: r.name, word: nm, idx: idx };
        }
      });
    });
    return best;
  }

  /* 이름 끝에 붙은 조사 하나만 떼기. '이/가'는 뒤에 다른 말이 이어질 때만 뗍니다
     (연필깎이처럼 이름 자체가 '이'로 끝나는 말을 망가뜨리지 않으려고) */
  var KEEP_I = ['연필깎이', '손톱깎이', '고양이', '강아지', '호미', '잠자리'];
  function voiceTidy(s, allowIGA) {
    var t = cleanName(s);
    t = t.replace(/^(?:내|내가|제|제가|나의|우리|그|이|저|좀|혹시|그냥|바로|약간)\s+/, '').trim();
    if (!t) return '';
    if (/[은는을를도만]$/.test(t) && t.length >= 2) return t.slice(0, -1).trim();
    if (allowIGA && /[이가]$/.test(t) && t.length >= 3) {
      for (var i = 0; i < KEEP_I.length; i++) if (t === KEEP_I[i]) return t;
      return t.slice(0, -1).trim();
    }
    return t.replace(/\s+/g, ' ').trim();
  }

  function cleanDetail(s) {
    var t = cleanName(s);
    t = t.replace(/^(?:그|이|저|바로|대충|대략)\s+/, '').trim();
    t = t.replace(/^(?:에다가|에다|에)\s*/, '').trim();
    t = t.replace(/\s*(?:에다가|에다|에)$/, '').trim();
    return t;
  }

  /* 위치 이름이 먼저 나오는 문장에서 [물건, 위치] 로 가르기 */
  function splitPhrase(p) {
    var t = cleanName(p), at = -1, len = 0;
    for (var i = 0; i < LOC_WORDS.length; i++) {
      var w = LOC_WORDS[i], idx = t.indexOf(w);
      if (idx < 0) continue;
      if (at < 0 || idx < at || (idx === at && w.length > len)) { at = idx; len = w.length; }
    }
    if (at <= 0) return ['', t];
    return [t.slice(0, at).trim(), t.slice(at).trim()];
  }

  /* "아이방 책상 서랍에 연필깎이 넣었어" · "여권은 안방 서랍 두 번째 칸에 있어"
     → { name, detail, roomId, roomName }   (두 말 순서 모두) */
  /* 말끝에 붙는 동작말 — 물건 이름에 섞이지 않게 먼저 걷어냅니다
     ("현관 앞 바구니에 우산 넣어 줘" → 이름은 "우산") */
  var VOICE_ACTION_TAIL = ['넣어 주세요', '넣어 주실래요', '넣어 주라', '넣어 놔요', '등록해 주세요', '저장해 주세요',
    '올려 주세요', '놔 주세요', '둬 주세요', '해 주세요', '넣어 주실래', '올려 주실래',
    '넣어 줘요', '넣어 놔', '등록해 줘', '저장해 줘', '올려 줘', '놔 줘', '둬 줘', '해 줘', '해 놔',
    '넣어줘', '넣어놔', '등록해줘', '저장해줘', '올려줘', '놔줘', '둬줘', '해줘', '해놔',
    '주세요', '주실래요', '주실래', '줘봐', '줘', '넣어', '놔', '둬'];

  function stripActionTail(s) {
    for (var k = 0; k < 4; k++) {
      var cut = false;
      for (var i = 0; i < VOICE_ACTION_TAIL.length; i++) {
        var t = VOICE_ACTION_TAIL[i];
        if (s.length > t.length + 1 && s.slice(-t.length) === t) {
          s = s.slice(0, s.length - t.length).trim();
          cut = true;
          break;
        }
      }
      if (!cut) break;
    }
    return s;
  }

  function parseVoiceItem(raw, roomList) {
    var out = { name: '', detail: '', roomId: '', roomName: '' };
    var s = String(raw || '').replace(/[?!.,~…"'“”‘’·、]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return out;
    s = s.replace(/^(?:자|좀|저기|음|어|그|이제|일단)\s+/, '');
    s = s.replace(/(?:등록해\s*줘|등록해줘|등록할게|등록|추가해\s*줘|추가해줘|추가할게|추가|기록해\s*줘|기록해줘|저장해\s*줘|저장해줘|알려줄게|말할게|말해줄게)\s*$/, '').trim();
    s = stripActionTail(s);
    var prev;
    do { prev = s; s = stripActionTail(s.replace(VOICE_VERB, '').trim()); } while (s !== prev);
    if (!s) return out;

    var hit = findRoomWord(s, roomList);
    var before = '', after = s;
    if (hit) {
      out.roomId = hit.id;
      out.roomName = hit.room;
      before = s.slice(0, hit.idx).replace(/[,\s]+$/, '');
      after = s.slice(hit.idx + hit.word.length).replace(/^\s*(?:에다가|에다|에|은|는|이|가|을|를|도|만|으로|로)(?=\s|$)\s*/, '');
    }

    /* 위치를 알려 주는 조사 '에/으로' 찾기 (에어컨처럼 '에'로 시작하는 말은 건너뜀) */
    var loc = after.match(/(?:에(?:다가|다)?|으로|로)(?=\s|$)/);
    var namePhrase = '', detailPhrase = '';

    if (hit) {
      if (loc) {
        detailPhrase = after.slice(0, loc.index);
        namePhrase = after.slice(loc.index + loc[0].length);
        out.name = cleanName(namePhrase) ? voiceTidy(namePhrase, false) : voiceTidy(before, true);
      } else if (cleanName(before)) {
        out.name = voiceTidy(before, true);
        detailPhrase = after;
      } else {
        out.name = voiceTidy(after, false);
      }
      out.detail = cleanDetail(detailPhrase);
    } else if (loc) {
      detailPhrase = s.slice(0, loc.index);
      namePhrase = s.slice(loc.index + loc[0].length);
      if (cleanName(namePhrase)) {
        out.detail = cleanDetail(detailPhrase);
        out.name = voiceTidy(namePhrase, false);
      } else {
        var sp = splitPhrase(detailPhrase);
        out.name = voiceTidy(sp[0], true);
        out.detail = cleanDetail(sp[1]);
      }
    } else {
      out.name = voiceTidy(s, true);
    }
    return out;
  }

  function hasMoveIntent(text) { return MOVE_RE.test(String(text || '')); }
  function isQuestion(text) { return ASK_RE.test(String(text || '')); }

  /* '서랍' → '으로', '거실' → '로' (받침에 맞춰) */
  function roParticle(word) {
    var s = String(word || '');
    if (!s) return '로';
    var c = s.charCodeAt(s.length - 1);
    if (c < 0xAC00 || c > 0xD7A3) return '로';
    var jong = (c - 0xAC00) % 28;
    return (jong === 0 || jong === 8) ? '로' : '으로';
  }
  /* '안방' → '을', '거실' → '를' */
  function eulParticle(word) {
    var s = String(word || '');
    if (!s) return '을';
    var c = s.charCodeAt(s.length - 1);
    if (c < 0xAC00 || c > 0xD7A3) return '을';
    return ((c - 0xAC00) % 28 === 0) ? '를' : '을';
  }

  /* --------------------------------------------------- 음성 인식 (듣기) 상태 */
  var voice = { rec: null, mode: '', final: '', interim: '', err: '', timer: 0, native: false, sub: null };

  function voicePanel(mode) {
    if (mode === 'search') return { btn: $('#fabMic'), bar: $('#vSearchBar'), text: $('#vSearchText') };
    if (mode === 'add') return { btn: $('#voiceAdd'), bar: $('#vAddBar'), text: $('#vAddText') };
    return {};
  }

  function voiceUiReset() {
    if (voice.timer) { clearTimeout(voice.timer); voice.timer = 0; }
    if (voice.sub && voice.sub.remove) { try { voice.sub.remove(); } catch (e) {} }
    voice.sub = null;
    voice.rec = null; voice.mode = ''; voice.final = ''; voice.interim = ''; voice.err = ''; voice.native = false;
    ['search', 'add'].forEach(function (m) {
      var p = voicePanel(m);
      if (p.btn) p.btn.classList.remove('on');
      if (p.bar) p.bar.hidden = true;
      if (p.text) p.text.textContent = '듣고 있어요…';
    });
    var am = $('#voiceAddMain'), as = $('#voiceAddSub');
    if (am) am.textContent = '말로 등록하기';
    if (as) as.textContent = VOICE_ADD_HINT;
  }

  /* '그만' — 어떤 경우에도 듣기 UI 를 바로 닫습니다.
     음성 인식이 멈춰 있거나 네이티브 호출이 실패해도 바가 남아 있으면 안 됩니다. */
  function voiceStop() {
    var wasMode = voice.mode;
    var wasNative = voice.native;
    var mid = (voice.interim || voice.final || '').trim();
    if (voice.timer) { clearTimeout(voice.timer); voice.timer = 0; }
    if (voice.rec) { try { voice.rec.stop(); } catch (e) {} }
    if (wasNative) {
      var NP = voicePlugin();
      if (NP) {
        /* 진행 중인 인식은 취소하고, 없으면 그만 듣기 */
        try {
          if (typeof NP.cancelListening === 'function') NP.cancelListening();
          else if (typeof NP.stopListening === 'function') NP.stopListening();
        } catch (e) { /* 실패해도 UI 는 닫는다 */ }
      }
    }
    voiceUiReset();                       /* 무조건 바로 닫기 (모드·바·버튼·타이머) */
    /* 찾기 모드에서 한 글자라도 들은 게 있으면 그대로 찾아 줍니다 (등록·옮기기는 부분 문장으로 실행하지 않음) */
    if (wasMode === 'search' && mid.length >= 2) voiceSearchDone(mid);
  }

  /* 앱 안에서의 듣기 — 안드로이드 SpeechRecognizer 결과를 바로 voiceSearchDone() 으로 넘깁니다 */
  function nativeVoiceStart(mode, NP) {
    if (voice.mode === mode) { voiceStop(); return; }   /* 한 번 더 누르면 그만 */
    voiceUiReset();
    voice.mode = mode;
    voice.native = true;

    var panel = voicePanel(mode);
    if (panel.btn) panel.btn.classList.add('on');
    if (panel.bar) panel.bar.hidden = false;
    if (panel.text) panel.text.textContent = '듣고 있어요…';
    if (mode === 'search') {
      var qEl = $('#q');
      if (qEl) qEl.blur();
      showAnswer('');
      if (panel.text) panel.text.textContent = '듣고 있어요… “여권 어디 있지?” · “아이방 서랍에 연필깎이”';
    }

    /* 듣는 동안 알아들은 글자를 보여 줍니다 (있으면) */
    var sub = null;
    try {
      if (typeof NP.addListener === 'function') {
        sub = NP.addListener('partialResult', function (d) {
          var t = (d && d.text) || '';
          if (!t || voice.mode !== mode) return;
          voice.interim = t;
          if (panel.text) panel.text.textContent = t;
        });
      }
    } catch (e) { sub = null; }
    voice.sub = sub;

    var finished = false;
    function settle(text, errCode) {
      if (finished) return;
      finished = true;
      if (voice.timer) { clearTimeout(voice.timer); voice.timer = 0; }
      if (sub && sub.remove) { try { sub.remove(); } catch (e) {} }
      sub = null;
      voice.sub = null;
      if (voice.mode !== mode) return;          /* 그만 눌렀거나 이미 정리됨 */
      voiceUiReset();
      if (errCode) { nativeVoiceError(errCode); return; }
      var t = String(text || '').trim();
      if (!t) { showAnswer('잘 안 들렸어요. 한 번 더 말해 주세요.'); return; }
      if (panel.btn && panel.btn.blur) panel.btn.blur();
      if (mode === 'search') voiceSearchDone(t);
      else if (mode === 'add') voiceAddDone(t);
      else voiceMoveDone(t);
    }

    try {
      NP.startListening().then(function (r) {
        settle(r && r.text, '');
      }).catch(function (e) {
        settle('', nativeErrorCode(e));
      });
    } catch (e) {
      settle('', 'start_failed');
    }

    /* 안드로이드 음성 인식이 대답 없이 멈추는 경우를 대비한 안전장치 */
    voice.timer = setTimeout(function () {
      voice.timer = 0;
      if (finished) return;
      try { NP.stopListening(); } catch (e) {}
      setTimeout(function () {
        var t = (voice.interim || '').trim();
        settle(t, t ? '' : 'timeout');
      }, 1200);
    }, 11000);
  }

  function voiceStart(mode) {
    var NP = voicePlugin();
    if (NP) { nativeVoiceStart(mode, NP); return; }      /* 안드로이드 앱 */
    if (!SR) { showToast(SR_MSG); return; }
    if (voice.mode === mode) { voiceStop(); return; }   /* 한 번 더 누르면 그만 */
    if (voice.rec) { try { voice.rec.abort ? voice.rec.abort() : voice.rec.stop(); } catch (e) {} }
    voiceUiReset();

    var rec;
    try { rec = new SR(); } catch (e) { showToast(SR_MSG); return; }
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    voice.rec = rec; voice.mode = mode;

    var panel = voicePanel(mode);
    if (panel.btn) panel.btn.classList.add('on');
    if (panel.bar) panel.bar.hidden = false;
    if (panel.text) panel.text.textContent = '듣고 있어요…';
    if (mode === 'search') {
      var qEl = $('#q');
      if (qEl) qEl.blur();
      showAnswer('');
      if (panel.text) panel.text.textContent = '듣고 있어요… “여권 어디 있지?” · “아이방 서랍에 연필깎이”';
    }

    rec.onresult = function (ev) {
      var fin = '', itr = '', i;
      for (i = 0; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (!r || !r[0]) continue;
        if (r.isFinal) fin += r[0].transcript; else itr += r[0].transcript;
      }
      if (fin) voice.final = (voice.final + ' ' + fin).trim();
      voice.interim = itr;
      var live = (voice.final + ' ' + itr).trim();
      if (live && panel.text) panel.text.textContent = live;
      if (voice.timer) { clearTimeout(voice.timer); voice.timer = 0; }
    };
    rec.onerror = function (ev) {
      voice.err = (ev && (ev.error || ev.message)) || 'error';
    };
    rec.onend = function () {
      if (voice.mode !== mode) return;
      var text = (voice.final || voice.interim || '').trim();
      var err = voice.err;
      voiceUiReset();
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        showToast('마이크를 쓸 수 없어요. 주소창 옆 자물쇠에서 마이크를 허용해 주세요.');
        return;
      }
      if (err === 'network') {
        showToast('음성 인식 서버에 연결하지 못했어요. 인터넷을 확인해 주세요.');
        return;
      }
      if (!text) { showToast('잘 안 들렸어요. 한 번 더 말해 주세요.'); return; }
      if (panel.btn && panel.btn.blur) panel.btn.blur();
      if (mode === 'search') voiceSearchDone(text);
      else if (mode === 'add') voiceAddDone(text);
      else voiceMoveDone(text);
    };

    try { rec.start(); }
    catch (e) { voiceUiReset(); showToast(SR_MSG); return; }
    voice.timer = setTimeout(function () {
      voice.timer = 0;
      if (voice.mode === mode && !voice.final && !voice.interim) { try { rec.stop(); } catch (e) {} }
    }, 9000);
  }

  /* --------------------------------------------- 찾기 (+ 목소리로 답해 주기) */
  var answerT = 0;
  function showAnswer(text) {
    var el = $('#vAnswer');
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    $('#vAnswerText').textContent = text;
    el.hidden = false;
  }

  /* 이름으로 물건 위치를 찾아 말로 답합니다. "안방, 서랍 두 번째 칸에 있어요!"
     같은 이름이 여러 방에 있으면 "안방 외 1곳에 있어요" */
  function answerFor(text) {
    var n = norm(text);
    if (!n || !items.length) return null;
    var hits = items.filter(function (it) { return norm(it.name) === n; });
    if (!hits.length) hits = items.filter(function (it) { return norm(it.name).indexOf(n) >= 0; });
    if (!hits.length) hits = items.filter(function (it) { return itemMatches(it, n); });
    if (!hits.length) return null;
    var order = [], byRoom = {};
    hits.forEach(function (it) {
      if (!byRoom[it.room_id]) { byRoom[it.room_id] = []; order.push(it.room_id); }
      byRoom[it.room_id].push(it);
    });
    var first = byRoom[order[0]][0];
    var rm = roomName(first.room_id);
    var det = cleanName(first.detail || '');
    var said = order.length > 1
      ? rm + ' 외 ' + (order.length - 1) + '곳에 있어요!'
      : rm + (det ? ', ' + det + '에 있어요!' : '에 있어요!');
    return { text: said, item: first, rooms: order.length };
  }

  function sayAnswer(text) {
    showAnswer(text);
    speakText(text);
  }

  /* 큰 마이크 하나 — 들은 말을 알아서 나눠 처리합니다.
     "여권 어디 있지?" → 말로 찾기 (+ 목소리 답) · "아이방 서랍에 연필깎이" → 말로 즉시 등록
     · "여권 거실 서랍으로" → 말로 위치 옮기기 */
  function voiceSearchDone(text) {
    var tail = String(text || '').replace(/[?!.,~\s]+$/, '');
    if (hasMoveIntent(text) || /(?:으로|로)$/.test(tail)) { voiceMoveDone(text, null); return; }
    if (!isQuestion(text)) {
      var p = parseVoiceItem(text, rooms);
      if (p.name && p.name.length >= 2) {
        var known = items.filter(function (it) { return norm(it.name) === norm(p.name); });
        if (known.length) {          /* 이미 아는 물건이면 또 등록하지 않고 지금 위치를 답해 줍니다 */
          var qEl0 = $('#q');
          if (qEl0) qEl0.value = p.name;
          setQuery(p.name);
          var a0 = answerFor(p.name);
          if (a0) sayAnswer(a0.text);
          return;
        }
        if (p.roomId) {              /* 물건 이름도 방도 다 들었으면 시트 없이 바로 저장 */
          voiceQuickAdd(p);
          return;
        }
        openSheetNew(selected);
        voiceAddDone(text);          /* 방만 골라서 저장하기만 누르면 됩니다 */
        showToast('방만 골라서 저장해 주세요');
        return;
      }
      if (p.roomId || p.detail) {    /* 방은 들었는데 물건 이름을 못 들은 경우 */
        openSheetNew(p.roomId || selected);
        voiceAddDone(text);
        showToast(p.name ? '물건 이름을 한 번 더 말해 주세요' : '물건 이름을 말해 주세요');
        return;
      }
    }
    voiceFindDone(text);
  }

  /* 들은 말에서 찾을 이름만 남겨 검색하고 위치를 읽어 줍니다 */
  function voiceFindDone(text) {
    var cleaned = cleanVoiceQuery(text);
    if (!cleaned) { showToast('무슨 물건인지 못 들었어요. 한 번 더 말해 주세요.'); return; }
    var qEl = $('#q');
    if (qEl) qEl.value = cleaned;
    setQuery(cleaned);
    var ans = answerFor(cleaned);
    if (ans) {
      sayAnswer(ans.text);
      happy();
    } else {
      showAnswer('');
      showToast('‘' + cleaned + '’은 아직 등록된 물건이 없어요');
    }
  }

  /* 메인 마이크에서 들은 등록 문장을 확인 시트 없이 바로 저장합니다.
     "여권은 안방 서랍 두 번째 칸에 있어" → 안방 · 서랍 두 번째 칸 · 여권을 넣고
     화면을 바로 고친 뒤 "안방, 서랍 두 번째 칸에 여권 등록했어요!" 하고 읽어 줍니다. */
  var voiceSaving = false;
  async function voiceQuickAdd(p) {
    if (voiceSaving) { showToast('방금 등록하는 중이에요. 잠깐만요!'); return; }
    var name = cleanName(p.name || '');
    var roomId = p.roomId || '';
    if (!name || !roomId || !house) return;
    var detail = cleanDetail(p.detail || '');
    var rm = roomName(roomId);
    var myName = (me && me.display_name) || suggestName() || '가족';
    var myColor = me && typeof me.color_index === 'number' ? me.color_index : 0;

    voiceSaving = true;
    try {
      var ins = await sb.from('findme_items').insert({
        house_id: house.id,
        room_id: roomId,
        name: name,
        detail: detail,
        photo_path: null,
        created_by_user_id: user.id,
        created_by_name: myName,
        created_by_color: myColor
      });
      dbErr(ins);
    } catch (e) {
      voiceSaving = false;
      /* 저장에 실패하면 들은 말을 잃지 않도록 시트에 채워 두고 다시 저장할 수 있게 합니다 */
      openSheetNew(roomId);
      $('#fName').value = name;
      $('#fDetail').value = detail;
      buildQuick();
      flashField('#fName');
      showToast(errText(e) + ' · 저장하기를 눌러 다시 시도해 주세요');
      return;
    }
    voiceSaving = false;

    /* 서버 응답을 기다리지 않고 화면부터 바로 반영합니다 */
    items.push({
      id: 'tmp-' + Date.now(),
      house_id: house.id,
      room_id: roomId,
      name: name,
      detail: detail,
      photo_path: null,
      created_at: new Date().toISOString(),
      created_by_name: myName,
      created_by_color: myColor
    });
    selected = roomId;
    q = ''; qRaw = '';
    var qEl = $('#q');
    if (qEl) qEl.value = '';
    var cq = $('#clearQ');
    if (cq) cq.hidden = true;
    showAnswer('');
    if (detailOpen) closeDetail(true);
    renderHouse();
    render();
    happy();
    speakText(detail ? rm + ', ' + detail + '에 ' + name + ' 등록했어요!' : rm + '에 ' + name + ' 등록했어요!');
    showToast('✅ 등록 완료 · ' + rm + ' · ' + name);

    /* 실제 DB 행으로 맞추기 (다른 가족 화면과도 곧 같아집니다) */
    try {
      await loadHouseData();
      renderHouse();
      render();
    } catch (e) { /* 새로 고침이 늦어도 위에서 이미 등록돼 있어요 */ }
  }

  function flashField(sel) {
    var el = $(sel);
    if (!el) return;
    el.classList.remove('vfilled');
    void el.offsetWidth;
    el.classList.add('vfilled');
    setTimeout(function () { el.classList.remove('vfilled'); }, 1300);
  }

  function voiceAddDone(text) {
    if (!sheetOpen) return;
    var p = parseVoiceItem(text, rooms);
    var parts = [];
    if (p.roomId) {
      pickRoom = p.roomId;
      buildRoomPick();
      parts.push(roomName(p.roomId));
    }
    if (p.detail) {
      $('#fDetail').value = p.detail;
      buildQuick();
      flashField('#fDetail');
      parts.push(p.detail);
    }
    if (p.name) {
      $('#fName').value = p.name;
      $('#fName').classList.remove('bad');
      $('#errName').hidden = true;
      flashField('#fName');
      parts.push(p.name);
    }
    if (!parts.length) {
      showToast('못 알아들었어요. “아이방 서랍에 연필깎이”처럼 말해 주세요.');
      return;
    }
    if (!p.name) {
      showToast(parts.join(' · ') + ' 채웠어요 · 물건 이름을 말해 주세요');
      return;
    }
    showToast(parts.join(' · ') + ' 채웠어요!');
  }

  /* ------------------------------------------------------- 위치 옮기기 (수정) */
  async function voiceMoveDone(text) {
    var p = parseVoiceItem(text, rooms);
    if (!p.roomId) {
      showToast('어느 방으로 옮겼는지 말해 주세요. “거실 서랍으로 옮겼어”');
      return;
    }
    if (!p.name) { showToast('무슨 물건을 옮겼는지 말해 주세요.'); return; }
    var n = norm(p.name);
    var cands = items.filter(function (it) { return norm(it.name) === n; });
    if (!cands.length) cands = items.filter(function (it) { return norm(it.name).indexOf(n) >= 0; });
    if (!cands.length) {
      showToast('‘' + p.name + '’은 아직 등록된 물건이 없어요');
      return;
    }
    var keySet = {};
    cands.forEach(function (it) { keySet[keyOf(it)] = 1; });
    if (Object.keys(keySet).length > 1) {
      var qEl0 = $('#q');
      if (qEl0) qEl0.value = p.name;
      setQuery(p.name);
      showToast('같은 이름이 ' + Object.keys(keySet).length + '곳에 있어요. 옮길 것을 골라 주세요');
      return;
    }
    var ids = cands.map(function (it) { return it.id; });
    var label = cands[0].name;

    var detail = p.detail || '';
    var rm = roomName(p.roomId);
    try {
      var res = await sb.from('findme_items').update({ room_id: p.roomId, detail: detail }).in('id', ids);
      if (res && res.error) throw new Error(res.error.message || String(res.error));
    } catch (e) {
      showToast(errText(e));
      return;
    }
    try {
      await loadHouseData();
    } catch (e) { /* 새로 고침이 늦어도 아래에서 다시 그립니다 */ }
    selected = p.roomId;
    q = ''; qRaw = '';
    var qEl = $('#q');
    if (qEl) qEl.value = '';
    var cq = $('#clearQ');
    if (cq) cq.hidden = true;
    showAnswer('');
    if (detailOpen) closeDetail(true);
    renderHouse();
    render();
    showToast(label + ' 위치를 ' + rm + (detail ? ' · ' + detail : '') + roParticle(detail || rm) + ' 옮겼어요!');
    var sayText = (detail ? rm + ' ' + detail : rm) + roParticle(detail || rm) + ' 옮겼어요!';
    speakText(sayText);
  }

  /* --------------------------------------------------------- 목소리로 읽기 */
  function speakText(text) {
    if (!text) return false;
    /* 앱: 안드로이드 TTS(한국어)로 읽어 줍니다 — 웹뷰 speechSynthesis 는 앱에서 소리가 안 납니다 */
    var NP = voicePlugin();
    if (NP && typeof NP.speak === 'function') {
      try {
        NP.speak({ text: String(text) }).catch(function () { webSpeak(text); });
        return true;
      } catch (e) { /* 아래 웹 읽기로 */ }
    }
    return webSpeak(text);
  }

  function webSpeak(text) {
    if (!text) return false;
    if (!('speechSynthesis' in window) || typeof window.SpeechSynthesisUtterance !== 'function') {
      showToast('이 브라우저에서는 읽어 주기를 지원하지 않아요.');
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      var u = new window.SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      u.rate = 0.95;
      var vs = window.speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++) if (/^ko/i.test(vs[i].lang)) { u.voice = vs[i]; break; }
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) {
      showToast('읽어 주지 못했어요.');
      return false;
    }
  }

  function speakDetail() {
    if (!detailState) return;
    var g = groupByKey(detailState.key);
    if (!g) return;
    var room = roomName(g.room_id);
    var d = cleanName(g.detail || '');
    var said = d ? room + ', ' + d + (/에$/.test(d) ? ' 있어요' : '에 있어요') : room + '에 있어요';
    if (!speakText(said)) return;
    var b = $('.dsay');
    if (b) { b.classList.add('on'); setTimeout(function () { b.classList.remove('on'); }, 1500); }
  }

  /* 시험·점검용 (앱 동작에는 쓰이지 않습니다) */
  window.FINDME_VOICE = {
    cleanQuery: cleanVoiceQuery,
    parseItem: parseVoiceItem,
    answerFor: answerFor,
    hasMoveIntent: hasMoveIntent,
    isQuestion: isQuestion,
    ro: roParticle,
    speak: speakText,
    supported: !!(SR || voicePlugin()),
    native: !!voicePlugin()
  };

  /* ================================================================== 이벤트 */
  var bound = false;

  function setQuery(v) {
    q = norm(v);
    qRaw = String(v || '').replace(/^\s+|\s+$/g, '');
    var cq = $('#clearQ'); if (cq) cq.hidden = !String(v || '').length;
    render();
  }

  async function switchHouse(id) {
    if (!id || (house && house.id === id)) return;
    await openHouse(id);
    renderFam();
    showToast('‘' + house.name + '’으로 바꿨어요');
  }

  async function openAddHouse(which) {
    var name = cleanName($('#famHouseName') ? $('#famHouseName').value : '');
    var code = cleanName($('#famCode') ? $('#famCode').value : '');
    var myName = (me && me.display_name) || suggestName() || '가족';
    try {
      if (which === 'create') {
        if (!name) { showToast('우리 집 이름을 적어 주세요'); return; }
        var res = await sb.rpc('create_house', { p_name: name, p_display_name: myName });
        if (res.error) throw new Error(translateRpcError(res.error, '우리 집을 만들지 못했어요.'));
        var row = res.data || {};
        await loadHouses();
        addingHouse = false;
        await openHouse(row.id || houses[houses.length - 1].id);
        renderFam();
        showToast('‘' + house.name + '’을 만들었어요');
      } else {
        if (!code) { showToast('초대 코드를 적어 주세요'); return; }
        var jr = await sb.rpc('join_house_by_code', { p_code: code, p_display_name: myName });
        if (jr.error) throw new Error(translateRpcError(jr.error, '초대 코드로 들어가지 못했어요.'));
        var jrow = jr.data || {};
        await loadHouses();
        addingHouse = false;
        await openHouse(jrow.id || houses[houses.length - 1].id);
        renderFam();
        showToast('가족과 같은 집에 들어왔어요');
      }
    } catch (e) {
      showToast(errText(e));
    }
  }

  function bindUi() {
    if (bound) return;
    bound = true;

    $('#btnGoogleLogin').addEventListener('click', signInWithGoogle);
    $('#obSignOut').addEventListener('click', async function (e) {
      e.preventDefault();
      await signOut();
    });

    $('#btnCreateHouse').addEventListener('click', async function () {
      var myName = cleanName($('#obMyName').value) || suggestName();
      var name = cleanName($('#obHouseName').value) || '우리 집';
      var err = $('#obCreateErr');
      err.hidden = true;
      if (!myName) { err.textContent = '내 이름을 적어 주세요.'; err.hidden = false; return; }
      this.disabled = true;
      try { await createHouse(name, myName); }
      catch (e) { err.textContent = errText(e); err.hidden = false; }
      finally { this.disabled = false; }
    });

    $('#btnJoinHouse').addEventListener('click', async function () {
      var code = cleanName($('#obCode').value);
      var myName = cleanName($('#obMyName').value) || suggestName();
      var err = $('#obJoinErr');
      err.hidden = true;
      if (!code) { err.textContent = '초대 코드를 적어 주세요.'; err.hidden = false; return; }
      if (!myName) { err.textContent = '내 이름을 적어 주세요.'; err.hidden = false; return; }
      this.disabled = true;
      try { await joinHouse(code, myName); }
      catch (e) { err.textContent = errText(e); err.hidden = false; }
      finally { this.disabled = false; }
    });

    $('#obCode').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('#btnJoinHouse').click(); }
    });
    $('#obMyName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('#btnCreateHouse').click(); }
    });
    if ($('#obMyName')) $('#obMyName').addEventListener('input', function () { if (!obArt) paintObChar(); });
    if ($('#obChar')) $('#obChar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-obart]');
      if (!b) return;
      obArt = b.getAttribute('data-obart');
      try { localStorage.setItem(PENDING_ART, obArt); } catch (err) {}
      paintObChar();
    });
    paintObChar();

    var micBtn = $('#fabMic');
    if (micBtn) micBtn.addEventListener('click', function () { voiceStart('search'); });
    var vStopBtn = $('#vSearchStop');
    if (vStopBtn) vStopBtn.addEventListener('click', voiceStop);
    var vAddStop = $('#vAddStop');
    if (vAddStop) vAddStop.addEventListener('click', voiceStop);

    /* 검색은 말로만 합니다(입력창은 화면에서 뺐어요). 음성 결과는 그대로 아래 목록에 떠요. */
    var qEl = $('#q');
    /* 말로 찾은 결과를 닫고 지도로 돌아가기 */
    var schClose = $('#searchClose');
    if (schClose) schClose.addEventListener('click', function () {
      if (qEl) qEl.value = '';
      q = ''; qRaw = '';
      var cqc = $('#clearQ'); if (cqc) cqc.hidden = true;
      showAnswer('');
      render();
    });

    /* 방 칸을 누르면 그 방이 ‘등록할 방’으로 골라집니다 (＋ 물건 등록의 기본 방) */
    var roomGrid = $('#roomGrid');
    if (roomGrid) {
      roomGrid.addEventListener('click', function (e) {
        if (dndSuppress) return;
        if (e.target.closest('.mchip') || e.target.closest('.rcadd')) return; /* 칩·＋ 물건은 각자 처리 */
        var c = e.target.closest('.roomcell');
        if (!c) return;
        if (qEl && qEl.value) {
          qEl.value = ''; q = ''; qRaw = '';
          var cqR = $('#clearQ'); if (cqR) cqR.hidden = true;
          showAnswer('');
        }
        selected = c.getAttribute('data-room');
        render();
        var snm = roomName(selected);
        showToast(snm + eulParticle(snm) + ' 골랐어요 · ＋ 물건 등록하면 여기로 들어가요');
      });
      roomGrid.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var c = e.target.closest('.roomcell');
        if (!c) return;
        e.preventDefault();
        selected = c.getAttribute('data-room');
        render();
      });
    }
    bindDragAndDrop();

    var fab = $('#fab');
    if (fab) fab.addEventListener('click', function () { openSheetNew(selected); });
    $('#housePill').addEventListener('click', openFam);
    paintRole(readQuestRole(), { quiet: true });
    $('#noteEdit').addEventListener('click', function (e) { e.stopPropagation(); openNoticeEditor(); });
    /* 마당 우체통 — 누르면 지금 받는 사람(To.)에게 쪽지 쓰기 */
    var mailBtn = $('#mailBtn');
    if (mailBtn) mailBtn.addEventListener('click', function (e) { e.preventDefault(); openNoticeEditor(); });
    $('#noteBub').addEventListener('click', function (e) {
      if (e.target.closest('.nedit')) return;
      if (e.target.closest('.ndone')) return;                                  /* ○ 는 체크만 */
      if (e.target.closest('[data-qrole]')) return;                            /* 역할 칩은 따로 */
      if (!roleLines(questRole).length) { openNoticeEditor(); return; }    /* 빈 말풍선을 누르면 바로 쓰기 */
      markRoleSeen();                                                      /* 쪽지를 본 것으로 */
    });
    $('#roleChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-qrole]');
      if (!b) return;
      e.preventDefault();
      setQuestRole(b.getAttribute('data-qrole'));
    });
    $('#noteList').addEventListener('click', function (e) {
      var d = e.target.closest('[data-ndone]');
      if (!d) return;
      e.preventDefault();
      toggleNoticeDone(parseInt(d.getAttribute('data-ndone'), 10));
    });
    /* 화면 폭이 바뀌어 칩이 한 줄 더 접히면 편지지 줄도 다시 맞춥니다 */
    window.addEventListener('resize', function () { try { alignPaperLines(); } catch (e) {} });
    $('#noticeRows').addEventListener('click', onNoticeRowsClick);
    var sroles = $('#sheetRoles');
    if (sroles) sroles.addEventListener('click', function (e) {
      var b = e.target.closest('[data-srole]');
      if (!b) return;
      e.preventDefault();
      setEditorRole(b.getAttribute('data-srole'));
    });
    $('#noticeRows').addEventListener('input', onNoticeRowsInput);
    $('#noticeAddRow').addEventListener('click', addNoticeRow);
    $('#noticePicker').addEventListener('click', onNoticePickerClick);
    $('#noticeForm').addEventListener('submit', function (e) { e.preventDefault(); saveNoticeFromSheet(); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && house && sb) loadNotices({ quiet: true });
    });
    $('#roomEdit').addEventListener('click', openRoomSheet);
    $('#loadErrRetry').addEventListener('click', async function () {
      hideLoadError();
      await openHouse(house ? house.id : (houses[0] || {}).id);
    });

    /* ---- 폼 ---- */
    $('#roomPick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pick]');
      if (!b) return;
      pickRoom = b.getAttribute('data-pick');
      buildRoomPick();
    });
    $('#qChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-qc]');
      if (!b) return;
      var c = b.getAttribute('data-qc');
      var segs = detailSegs($('#fDetail').value);
      var i = segs.indexOf(c);
      if (i >= 0) segs.splice(i, 1); else segs.push(c);
      $('#fDetail').value = segs.join(' · ');
      buildQuick();
    });
    $('#fDetail').addEventListener('input', buildQuick);

    ['fPhoto', 'fPhotoCam'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('change', function () { handlePhotoPick(el); });
      var lab = document.querySelector('label[for="' + id + '"]');
      if (lab && el) lab.addEventListener('click', function (e) { if (e.target.closest('a')) return; e.preventDefault(); el.click(); });
    });
    $('#photoDel').addEventListener('click', function () {
      photoLocal = '';
      photoPath = '';
      photoRemoved = true;
      clearPhotoInputs();
      setPhotoPreview();
    });

    $('#aiCandidates').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ai]');
      if (!b) return;
      applyAiCandidate(aiCandidateCache[parseInt(b.getAttribute('data-ai'), 10)]);
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      saveItem();
    });

    /* ---- 가족 ---- */
    $('#memberList').addEventListener('click', function (e) {
      if (e.target.closest('[data-ren]')) { editingMe = true; pickColor = false; pickChar = false; renderFam(); var ri = $('#mRenInput'); if (ri) { ri.focus(); ri.select(); } return; }
      if (e.target.closest('[data-ren-cancel]')) { editingMe = false; renderFam(); return; }
      if (e.target.closest('[data-ren-ok]')) { var inp = $('#mRenInput'); var v = inp ? inp.value : ''; editingMe = false; saveMyName(v); return; }
      if (e.target.closest('[data-color]')) { pickColor = !pickColor; pickChar = false; editingMe = false; renderFam(); return; }
      if (e.target.closest('[data-charmenu]')) { pickChar = !pickChar; pickColor = false; editingMe = false; renderFam(); return; }
      if (e.target.closest('[data-char]')) { onCharPick(e); return; }
      var sc = e.target.closest('[data-setcolor]');
      if (sc) { saveMyColor(parseInt(sc.getAttribute('data-setcolor'), 10)); return; }
    });
    $('#memberList').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.id === 'mRenInput') { e.preventDefault(); var v = e.target.value; editingMe = false; saveMyName(v); }
    });

    $('#houseSwitch').addEventListener('click', function (e) {
      var b = e.target.closest('[data-house]');
      if (b) switchHouse(b.getAttribute('data-house'));
    });

    $('#copyCode').addEventListener('click', async function () {
      var code = (house && house.invite_code) || '';
      var btn = this;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(code);
        else {
          var ta = document.createElement('textarea');
          ta.value = code; document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); document.body.removeChild(ta);
        }
        btn.textContent = '복사했어요 ✓';
        btn.classList.add('copied');
        setTimeout(function () { btn.textContent = '코드 복사'; btn.classList.remove('copied'); }, 1800);
      } catch (e) { showToast('코드를 길게 눌러 복사해 주세요'); }
    });

    $('#shareCode').addEventListener('click', async function () {
      var btn = this;
      var code = (house && house.invite_code) || '';
      var text = '우리 집 물건 찾기 앱 ‘찾아줘’ 초대 코드는 ' + code + ' 야. 앱에서 이 코드를 넣으면 같이 써!';
      function isCancel(err) {
        var m = (err && (err.name + ' ' + (err.message || err.error || ''))) || '';
        return /abort|cancel/i.test(m) || (err && err.errorCode === 'ERR_CANCELED');
      }
      /* 1) 안드로이드 네이티브 공유 시트 (@capacitor/share) — 카톡이 바로 뜬다 */
      var Share = plugin('Share');
      if (Share && Share.share) {
        try {
          await Share.share({ title: '찾아줘 초대', text: text, dialogTitle: '가족에게 초대 보내기' });
          return;
        } catch (e) {
          if (isCancel(e)) return;   // 사용자가 공유 시트를 닫음 — 클립보드로 넘어가지 않는다
        }
      }
      /* 2) 웹 공유 API */
      if (navigator.share) {
        try { await navigator.share({ title: '찾아줘 초대', text: text }); return; }
        catch (e) { if (isCancel(e)) return; }
      }
      /* 3) 공유를 쓸 수 없을 때만 클립보드 복사 — 안드로이드 시스템 '복사했어요' 토스트와 겹치지 않게 토스트는 띄우지 않는다 */
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          btn.textContent = '복사했어요 · 카톡에 붙여넣기 ✓';
          btn.classList.add('copied');
          setTimeout(function () { btn.textContent = '카톡으로 보내기'; btn.classList.remove('copied'); }, 2000);
          return;
        }
      } catch (e) {}
      showToast('아래 문구를 길게 눌러 복사해 주세요');
    });

    $('#addHouseBox').addEventListener('click', function (e) {
      if (e.target.closest('[data-addhouse]')) { addingHouse = true; renderFam(); return; }
      if (e.target.closest('[data-addhouse-cancel]')) { e.preventDefault(); addingHouse = false; renderFam(); return; }
      if (e.target.closest('#famCreateHouse')) { openAddHouse('create'); return; }
      if (e.target.closest('#famJoinHouse')) { openAddHouse('join'); return; }
    });

    $('#openSettingsFromFam').addEventListener('click', function () {
      openSettings();
    });

    /* ---- 방 ---- */
    $('#roomList').addEventListener('input', function (e) {
      var inp = e.target.closest('[data-room-name]');
      if (!inp) return;
      var id = inp.getAttribute('data-room-name');
      var v = inp.value.replace(/\s+/g, ' ').trim();
      if (!v) return;
      var r = roomById(id);
      if (r) r.name = v;
      renderHouse();
      clearTimeout(roomSaveT[id]);
      roomSaveT[id] = setTimeout(function () { renameRoom(id, v); }, 600);
    });
    $('#roomList').addEventListener('blur', function (e) {
      var inp = e.target.closest('[data-room-name]');
      if (!inp) return;
      var r = roomById(inp.getAttribute('data-room-name'));
      if (r && !inp.value.trim()) inp.value = r.name;
      if (r && inp.value.trim() && r.name !== inp.value.trim()) renameRoom(r.id, inp.value.trim());
    }, true);
    $('#roomList').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.closest('[data-room-name]')) { e.preventDefault(); e.target.blur(); }
    });
    $('#roomList').addEventListener('click', function (e) {
      var del = e.target.closest('[data-room-del]');
      if (del) {
        var id = del.getAttribute('data-room-del');
        if (rooms.length <= 1) { showToast('방은 최소 하나는 있어야 해요'); return; }
        deleteRoom(id);
        return;
      }
    });
    $('#roomAdd').addEventListener('click', addRoom);

    /* ---- 설정 ---- */
    $('#setNameSave').addEventListener('click', function () { saveMyName($('#setNameInput').value); });
    $('#setNameInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveMyName(this.value); this.blur(); }
    });
    $('#btnSignOut').addEventListener('click', async function () {
      closeSettings();
      closeFam();
      await signOut();
      showToast('로그아웃했어요');
    });
    $('#btnDeleteAccount').addEventListener('click', function () {
      $('#delAcctConfirm').hidden = false;
      $('#delAcctConfirm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('#cancelDelAcct').addEventListener('click', function () { $('#delAcctConfirm').hidden = true; });
    $('#yesDelAcct').addEventListener('click', async function () {
      this.disabled = true;
      this.textContent = '지우는 중…';
      try {
        var res = await sb.rpc('delete_my_account');
        if (res.error) throw new Error(translateRpcError(res.error, '계정을 지우지 못했어요.'));
        closeAllSheets();
        await signOut();
        showToast('계정을 지웠어요. 함께 쓰던 물건 기록은 가족에게 남아 있어요.');
      } catch (e) {
        showToast(errText(e));
      } finally {
        this.disabled = false;
        this.textContent = '계정 삭제';
      }
    });

    /* ---- 공통 ---- */
    document.addEventListener('click', function (e) {
      if (zoomOpen) { closeZoom(); return; }
      var z = e.target.closest('[data-zoom]');
      if (z) { openZoom(z.getAttribute('data-zoom'), (z.querySelector('img') || {}).alt || ''); return; }
      if (e.target.closest('[data-share-detail]')) { shareItemDetail(); return; }      if (e.target.closest('[data-del-detail]')) {
        var dc = $('#dConfirm'), dfo = $('#dFoot');
        if (dc) {
          dc.hidden = false;
          if (dfo) dfo.hidden = true;
          dc.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      if (e.target.closest('[data-del-cancel]')) {
        var dc2 = $('#dConfirm'), dfo2 = $('#dFoot');
        if (dc2) dc2.hidden = true;
        if (dfo2) dfo2.hidden = false;
        return;
      }
      var dy = e.target.closest('[data-del-yes]');
      if (dy) {
        var dg = detailState ? groupByKey(detailState.key) : null;
        if (dg) {
          dy.disabled = true;
          var dpr = deleteGroup(dg);
          if (dpr && dpr.then) dpr.then(function () { dy.disabled = false; }, function () { dy.disabled = false; });
        }
        return;
      }
      if (e.target.closest('[data-vans]')) {
        var at = $('#vAnswerText');
        if (at) speakText(at.textContent);
        return;
      }
      var op = e.target.closest('[data-open]');
      if (op) { openDetail(op.getAttribute('data-open'), op.getAttribute('data-item') || ''); return; }
      var ed = e.target.closest('[data-edit]');
      if (ed) {
        var g = groupByKey(ed.getAttribute('data-edit'));
        if (g) { closeDetail(true); openSheetEdit(g); }
        return;
      }
      var add = e.target.closest('[data-add]');
      if (add) { openSheetNew(add.getAttribute('data-add')); return; }
      var addq = e.target.closest('[data-add-q]');
      if (addq) { openSheetNew(selected, qRaw); return; }
      if (e.target.closest('[data-close-detail]')) { closeDetail(); return; }
      if (e.target.closest('[data-close-notice]')) { closeNoticeEditor(); return; }
      if (e.target.closest('[data-close]')) { closeSheet(); return; }
      if (e.target.closest('[data-close-fam]')) { closeFam(); return; }
      if (e.target.closest('[data-close-room]')) { closeRoomSheet(); return; }
      if (e.target.closest('[data-close-set]')) { closeSettings(); return; }
      var legal = e.target.closest('[data-legal]');
      if (legal) { e.preventDefault(); openLegal(legal.getAttribute('data-legal')); return; }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (zoomOpen) closeZoom();
      else if (noticePickRow >= 0) hideNoticePicker();
      else if (setOpen) closeSettings();
      else if (detailOpen) closeDetail();
      else if (roomOpen) closeRoomSheet();
      else if (famOpen) closeFam();
      else if (noticeOpen) closeNoticeEditor();
      else if (sheetOpen) closeSheet();
    });

    window.addEventListener('online', function () { hideLoadError(); });
    window.addEventListener('offline', function () { showLoadError('인터넷이 끊겼어요. 연결되면 다시 불러올게요.'); });
  }

  /* ================================================================ To. 받는 사람 쪽지
     · house_notices 표 한 줄(집 하나에 한 벌)에 lines 배열로 쪽지를 담습니다.
       줄 하나 = { role, by, by_name, item_id, name, text }
       role 은 받는 사람 — 'all'(To. 가족) 또는 가족 user_id.
       item_id 가 있으면 말풍선에 물건 칩으로 보이고, 그 칩을 누르면 그 물건의
       자세한 위치가 바로 열립니다.
     · 표가 아직 없으면(마이그레이션 전) 이 기기(localStorage)에만 저장하고
       시트 아래에 조용히 안내만 합니다. 화면은 그대로 동작합니다.
     · 받는 사람에게만 푸시 · NEW 배지가 가고, 가족이 고치면 Realtime + 20초 조회로 반영됩니다. */

  var NOTICE_MAX = 5;        /* 말풍선에 담기는 줄 수 (넘으면 스크롤) */
  var NOTICE_ROWS_MAX = 5;   /* 시트에서 쓸 수 있는 줄 수 (말풍선에 담기는 수와 같게) */

  function noticeStoreKey() { return 'findme_notices_' + (house ? house.id : 'none'); }

  /* ---- 받는 사람 도우미 — 'To. 가족' + '함께 쓰는 가족'(house_members)이 그대로 칩이 됩니다 ---- */
  function memberArtOk(a) {
    for (var i = 0; i < MEMBER_ARTS.length; i++) if (MEMBER_ARTS[i].id === a) return a;
    return null;
  }
  function hasJong(s) {                        /* 이름 끝에 받김이 있는지 — '엄마가' / '아들이' */
    var t = String(s || ''), c = t.charCodeAt(t.length - 1);
    if (isNaN(c) || c < 0xAC00 || c > 0xD7A3) return false;
    return (c - 0xAC00) % 28 !== 0;
  }
  function myKey() { return (me && me.user_id) || (user && user.id) || 'me'; }
  function myNickname() {
    var n = cleanName((me && me.display_name) || '');
    if (!n && user && user.user_metadata) n = cleanName(user.user_metadata.name || '');
    return n || '나';
  }
  /* 칩 차례 = 가족 명단 차례(joined_at 순). 가족이 아직 없으면 내 이름 하나. */
  function roleList() {
    if (members && members.length) {
      return members.map(function (m) {
        return { key: m.user_id, name: cleanName(m.display_name) || '가족',
                 color: typeof m.color_index === 'number' ? m.color_index : 0,
                 mine: m.user_id === myKey() };
      });
    }
    return [{ key: myKey(), name: myNickname(), color: 0, mine: true }];
  }
  function roleByKey(key) {
    if (key === ALL_KEY) return { key: ALL_KEY, name: '가족', color: null, mine: false };
    var list = roleList();
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }
  /* 말풍선 칩 차례 = 'To. 가족' → 가족 명단(joined_at 순) */
  function targetList() {
    var out = [{ key: ALL_KEY, name: '가족', color: null, mine: false }];
    return out.concat(roleList());
  }
  function targetName(key) {
    var r = roleByKey(key);
    return r ? r.name : '가족';
  }
  /* 이 받는 사람의 쪽지를 내가 받는 사람으로 볼 수 있는지 (NEW 배지·토스트 판단) */
  function targetIsMine(key) {
    if (key === ALL_KEY) return true;          /* To. 가족은 나에게도 온 쪽지 */
    return key === myKey();
  }
  /* 이름만 보고 캐릭터를 고릅니다 — 엄마·아빠·딸·아들, 모르면 첫 사람은 엄마·나머지는 아들 */
  function artFromName(name, idx) {
    var n = String(name || '');
    if (/엄마|어머니|맘|마미|모친/.test(n)) return 'mom';
    if (/아빠|아버지|파파|부친/.test(n)) return 'dad';
    if (/딸|언니|누나|여동생|소녀|공주/.test(n)) return 'girl';
    if (/아들|남동생|아이|어린이|막내|첫째|둘째|셋째/.test(n)) return 'son';
    return idx === 0 ? 'mom' : 'son';
  }
  function memberArt(key) {
    if (key === ALL_KEY) {                                  /* To. 가족 — 쓴 사람(없으면 나) 캐릭터 */
      var f = fromInfo(ALL_KEY);
      key = (f && f.id) || myKey();
    }
    var ov = roleArts[key];
    if (memberArtOk(ov)) return ov;                         /* 직접 고른 캐릭터가 먼저 */
    var list = roleList();
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return artFromName(list[i].name, i);
    return 'mom';
  }
  function firstRoleKey() { var l = targetList(); return l.length ? l[0].key : ALL_KEY; }
  /* 제목은 To. {받는 사람}, 그 아래 작게 From. {쓴 사람} */
  function questMeta(key) {
    var r = roleByKey(key) || { key: ALL_KEY, name: '가족' };
    var nm = r.name, isAll = r.key === ALL_KEY;
    return {
      id: r.key, name: nm, all: isAll, art: memberArt(r.key),
      title: 'To. ' + nm,
      edit: 'To. ' + nm,
      empty: isAll
        ? '가족 모두에게 남긴 쪽지가 아직 없어요'
        : nm + '에게 남긴 쪽지가 아직 없어요',
      to: isAll ? '가족 모두' : nm + '에게만'
    };
  }
  /* 그 받는 사람 쪽지를 마지막으로 쓴 사람 (lines 의 by_name → 같은 저장이면 updated_by_name) */
  function fromInfo(key) {
    var ls = roleLines(key), best = null;
    ls.forEach(function (l) {
      if (!l.by_name) return;
      if (!best || String(l.at || '') >= String(best.at || '')) best = l;
    });
    if (best) return { name: cleanName(best.by_name), id: best.by || null };
    /* 이 칩이 마지막으로 저장된 묶음이면 남은 updated_by_name 을 씁니다 */
    var latest = '';
    ls.forEach(function (l) { if (String(l.at || '') > latest) latest = String(l.at || ''); });
    if (latest && notices.updated_at && latest === String(notices.updated_at) && notices.updated_by_name)
      return { name: cleanName(notices.updated_by_name), id: notices.updated_by || null };
    return null;
  }
  function isMetaLine(l) { return !!(l && l.kind); }
  var LEGACY_ROLE = ['mom', 'dad', 'son', 'girl'];     /* 예전 판이 lines 에 적던 역할 이름 */
  function roleOfLine(l) {
    if (!l || l.kind) return null;                    /* 설정 줄은 쪽지가 아니에요 */
    if (l.role === ALL_KEY) return ALL_KEY;           /* To. 가족 */
    var list = roleList(), i;
    for (i = 0; i < list.length; i++) if (list[i].key === l.role) return list[i].key;
    var k = l.role ? LEGACY_ROLE.indexOf(l.role) : -1;
    if (k >= 0) return (list[k] || list[list.length - 1] || {}).key || null;   /* 예전 mom·dad·son → 명단 차례대로(모자라면 마지막 사람) */
    if (l.role) return null;                          /* 이제 없는 가족의 쪽지는 숨겨요 */
    return ALL_KEY;                                   /* role 이 없던 아주 예전 줄은 가족 몫 */
  }
  /* lines 안의 캐릭터 설정 줄을 읽어 칩·캐릭터·제목에 반영합니다 */
  function applyRoleArts() {
    roleArts = {};
    var ls = notices.lines || [];
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (l && l.kind === 'role_art' && l.arts && typeof l.arts === 'object') { roleArts = l.arts; break; }
    }
    var list = targetList(), keep = false;
    for (var k = 0; k < list.length; k++) if (list[k].key === questRole) keep = true;
    if (!keep) {                               /* 보던 받는 사람이 목록에 없으면 To. 가족으로 */
      questRole = ALL_KEY;
      try { localStorage.setItem(roleStoreKey(), questRole); } catch (e) {}
    }
    renderRoleChips();
    if ($('#noteBub')) paintRole(questRole, { quiet: true });
  }
  function roleLines(role) {
    return (notices.lines || []).filter(function (l) { return roleOfLine(l) === role; });
  }
  function roleIndexOf(role, k) {              /* 역할 안 k번째 줄의 notices.lines 전체 번호 */
    var all = notices.lines || [], n = -1;
    for (var i = 0; i < all.length; i++) {
      if (roleOfLine(all[i]) !== role) continue;
      n++;
      if (n === k) return i;
    }
    return -1;
  }
  function roleStamp(role) {                    /* 이 받는 사람에게 마지막으로 쪽지가 적힌 시각 */
    var st = '';
    roleLines(role).forEach(function (l) { if (l.at && String(l.at) > st) st = String(l.at); });
    return st;
  }
  function roleSeenKey(role) { return 'findme_quest_seen_' + (house ? house.id : 'none') + '_' + role; }
  function roleSeenAt(role) {
    try { return localStorage.getItem(roleSeenKey(role)) || ''; } catch (e) { return ''; }
  }
  /* NEW 배지 — 받는 사람에게만. 내가 쓴 쪽지도 새 소식이 아니에요. */
  function roleUnseen(role) {
    if (!targetIsMine(role)) return false;       /* 남에게 온 쪽지는 내 새 소식이 아니에요 */
    var st = roleStamp(role);
    if (!st) return false;
    if (st <= roleSeenAt(role)) return false;
    var f = fromInfo(role);
    if (f && f.id && f.id === myKey()) return false;
    return true;
  }
  function markRoleSeen(role) {
    role = role || questRole;
    var st = roleStamp(role);
    if (st) { try { localStorage.setItem(roleSeenKey(role), st); } catch (e) {} }
    paintNoticeBadge();
    paintRoleChips();
  }
  function roleStoreKey() { return 'findme_quest_role_' + (house ? house.id : 'none'); }
  function readQuestRole() {
    try {
      var r = localStorage.getItem(roleStoreKey()), list = targetList();
      if (!members.length) return (r === ALL_KEY) ? ALL_KEY : (r || ALL_KEY);
      for (var i = 0; i < list.length; i++) if (list[i].key === r) return r;
      return ALL_KEY;
    } catch (e) { return firstRoleKey(); }
  }
  function roleKeyOf(r) { return [r.item_id || '', r.name || '', r.text || ''].join('|'); }

  /* 쪽지 카드 머리 — 받는 사람 제목(To. 가족 / To. 이름)만 깔끔하게
     (NEW 배지·From. 표시는 2026-12-07 지선님 요청으로 걷어 냈습니다) */
  function paintNoticeBadge() {
    var b = $('#noteBub');
    var meta = questMeta(questRole);
    var t = $('#noteTitle'); if (t) t.textContent = meta.title;
    if (b) b.setAttribute('aria-label', meta.title + ' 쪽지');
  }

  /* 받는 사람 칩 — To. 가족 · To. 이름. (가족이 아직 없으면 칩 줄은 숨깁니다) */
  function renderRoleChips() {
    var box = $('#roleChips');
    if (!box) return;
    var list = targetList();
    box.hidden = list.length <= 1;
    if (box.hidden) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function (m) {
      var sel = m.key === questRole;
      return '<button type="button" class="qrole' + (sel ? ' on' : '') + '" role="tab" aria-selected="' + (sel ? 'true' : 'false') + '"'
        + ' data-qrole="' + esc(m.key) + '" aria-label="To. ' + esc(m.name) + ' 쪽지 보기">To. ' + esc(m.name) + '</button>';
    }).join('');
    paintRoleChips();
  }

  /* 칩 — 지금 보는 받는 사람만 진하게 (새 쪽지 점은 2026-12-07 걷어 냄) */
  function paintRoleChips() {
    var box = $('#roleChips');
    if (!box) return;
    targetList().forEach(function (m) {
      var b = box.querySelector('[data-qrole="' + m.key + '"]');
      if (!b) return;
      var on = m.key === questRole;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  /* 받는 사람을 바꿉니다 — 마당의 가족 그림은 그대로, 말풍선 제목·칩·NEW 배지만 함께 */
  function paintRole(role, opts) {
    if (roleByKey(role)) questRole = role;          /* 명단을 아직 못 불러왔으면 보던 그대로 */
    else questRole = ALL_KEY;
    paintNoticeBadge();
    paintRoleChips();
  }

  function setQuestRole(role, opts) {
    if (!roleByKey(role)) return;
    if (role === questRole) { markRoleSeen(role); return; }   /* 같은 사람을 다시 누르면 새 점만 지워요 */
    paintRole(role, opts);
    try { localStorage.setItem(roleStoreKey(), questRole); } catch (e) {}
    renderNotice();
    markRoleSeen(questRole);
  }

  function readLocalNotices() {
    try {
      var raw = localStorage.getItem(noticeStoreKey());
      if (!raw) return null;
      var o = JSON.parse(raw);
      return (o && Array.isArray(o.lines)) ? o : null;
    } catch (e) { return null; }
  }
  function resetNotices() {
    notices = { lines: [], updated_at: '', updated_by_name: '' };
    noticesReady = true;
    noticeOpen = false; noticeRows = []; noticePickRow = -1;
    var lc = readLocalNotices();          /* 이 기기에 캐시된 역할 설정만 먼저 그려요 */
    if (lc && lc.lines) notices = { lines: lc.lines.filter(isMetaLine), updated_at: '', updated_by_name: '' };
    questRole = readQuestRole();
    applyRoleArts();
  }

  /* ---- 읽기 (표가 있으면 서버, 없으면 이 기기) ---- */
  async function loadNotices(opts) {
    if (!sb || !house) return;
    var hid = house.id;
    var before = notices.updated_at;
    var res = null;
    try {
      res = await sb.from('house_notices')
        .select('house_id, lines, updated_by, updated_by_name, updated_at')
        .eq('house_id', hid)
        .maybeSingle();
    } catch (e) {
      res = { error: e };
    }
    if (!house || house.id !== hid) return;

    var emsg = res && res.error ? String(res.error.message || res.error || '') : '';
    if (emsg && /house_notices|PGRST205|schema cache|does not exist/i.test(emsg)) {
      /* 표가 아직 없어요 → 이 기기에 적어 둔 공지로 조용히 동작 */
      noticesReady = false;
      var lc = readLocalNotices();
      notices = lc || { lines: [], updated_at: '', updated_by_name: '' };
      applyRoleArts();
      renderNotice();
      return;
    }
    if (emsg) return;   /* 네트워크 등 — 지금 보이는 공지를 그대로 둡니다 */

    noticesReady = true;
    var row = res && res.data;
    if (row && Array.isArray(row.lines)) {
      notices = { lines: row.lines, updated_at: row.updated_at || '', updated_by: row.updated_by || null, updated_by_name: row.updated_by_name || '' };
      try { localStorage.setItem(noticeStoreKey(), JSON.stringify(notices)); } catch (e) {}
    } else {
      var l2 = readLocalNotices();
      notices = (l2 && (l2.lines || []).length) ? l2 : { lines: [], updated_at: '', updated_by_name: '' };
    }
    applyRoleArts();
    renderNotice();

    if (!(opts && opts.quiet === false) && before && notices.updated_at && before !== notices.updated_at && !document.hidden) {
      var fresh = targetList().filter(function (m) { return roleUnseen(m.key); });
      if (fresh.length === 1) showToast('💌 To. ' + fresh[0].name + ' 새 쪽지가 왔어요');
      else if (fresh.length > 1) showToast('💌 새 쪽지가 ' + fresh.length + '개 왔어요');
    }
    ownPendingArt();
  }

  /* ---- 말풍선 그리기 ----
     줄마다 맨 앞 ○ 를 누르면 완료 체크(✅)·줄 그음·한 사람 이름이 붙습니다.
     집에 쪽지가 하나도 없으면(어느 받는 사람에게도) 하얀 쪽지 카드는 통째로 숨기고
     마당을 짧게 줄여 우체통·강아지만 보이게 합니다. */
  function houseHasNotes() {
    var ls = notices.lines || [];
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (isMetaLine(l)) continue;
      if (!l.item_id && !l.name && !l.text) continue;
      if (roleOfLine(l) === null) continue;      /* 이제 없는 가족 몫은 세지 않아요 */
      return true;
    }
    return false;
  }
  var YARD_H = 220, YARD_H_EMPTY = 168;          /* 마당 svg 높이 (쪽지 없으면 짧게) */
  function renderNotice() {
    var list = $('#noteList');
    if (!list) return;
    var meta = questMeta(questRole);
    var ttl = $('#noteTitle'); if (ttl) ttl.textContent = meta.title;

    var has = houseHasNotes();
    var bub = $('#noteBub');
    if (bub) { bub.hidden = !has; bub.setAttribute('aria-label', meta.title + ' 쪽지'); }
    var scene = $('#houseScene');
    if (scene) scene.classList.toggle('yard-empty', !has);
    var yard = $('#houseYard');
    if (yard) {
      var vb = '0 0 340 ' + (has ? YARD_H : YARD_H_EMPTY);
      if (yard.getAttribute('viewBox') !== vb) yard.setAttribute('viewBox', vb);
    }

    var mine = roleLines(questRole);                     /* 지금 받는 사람의 줄만 */
    var lines = mine.slice(0, NOTICE_MAX);
    if (!lines.length) {
      list.innerHTML = '<span class="nempty">' + esc(meta.empty) + '<br /><b>📮</b> 우체통을 눌러 첫 쪽지를 써 보세요</span>';
    } else {
      list.innerHTML = lines.map(function (l, k) {
        var i = roleIndexOf(questRole, k);              /* notices.lines 안 전체 번호 */
        var it = l.item_id ? findItem(l.item_id) : null;
        var nm = (it && it.name) || l.name || '';
        var chip = nm
          ? (it
              ? '<button type="button" class="nitem" data-open="' + esc(keyOf(it)) + '" data-item="' + esc(it.id) + '" aria-label="' + esc(nm) + ' 위치 보기">' + esc(nm) + '</button>'
              : '<span class="nitem">' + esc(nm) + '</span>')
          : '';
        var tx = l.text ? '<span class="ntxt">' + esc(l.text) + '</span>' : '';
        if (!chip && !tx) return '';
        var done = !!l.done;
        var by = done && l.done_by
          ? '<span class="nby"><i class="ndot mc' + (typeof l.done_color === 'number' ? l.done_color : 0) + '" aria-hidden="true"></i>' + esc(l.done_by) + ' ✓</span>'
          : '';
        var nr = lines.length > 1 ? (k + 1) : '';   /* 한 줄뿐이면 번호는 생략 */
        return '<span class="nline' + (done ? ' done' : '') + '">'
          + '<button type="button" class="ndone' + (done ? ' on' : '') + '" data-ndone="' + i + '"'
            + ' aria-pressed="' + (done ? 'true' : 'false') + '" aria-label="' + (k + 1) + '번 쪽지 ' + (done ? '완료 취소' : '완료 체크') + '">'
            + (done ? '<span aria-hidden="true">✅</span>' : '') + '</button>'
          + (nr ? '<span class="nno">' + nr + '.</span>' : '')
          + '<span class="ntx">' + chip + tx + by + '</span></span>';
      }).join('');
    }
    var clr = $('#noteClear');
    if (clr) clr.hidden = !(mine.length && mine.every(function (l) { return !!l.done; }));
    alignPaperLines();
    paintNoticeBadge();
    paintRoleChips();
  }

  /* 편지지 줄 — 카드의 줄무늬가 쪽지 한 줄 높이(23px)에 딱 맞도록 시작 위치를 맞춥니다 */
  function alignPaperLines() {
    var bub = $('#noteBub'), list = $('#noteList');
    if (!bub || !list || bub.hidden) return;
    var brd = parseFloat(getComputedStyle(bub).borderTopWidth) || 0;
    var off = list.getBoundingClientRect().top - bub.getBoundingClientRect().top - brd;
    if (!(off > 0)) off = 0;
    bub.style.backgroundPositionY = (off % 23) + 'px';
  }

  /* ---- ○ 완료 체크 (누구든 체크할 수 있고, 가족 모두 같은 상태를 봅니다) ---- */
  function toggleNoticeDone(i) {
    var lines = (notices.lines || []).slice();
    if (!lines[i]) return;
    var role = roleOfLine(lines[i]);
    var done = !lines[i].done;
    var mine = (me && cleanName(me.display_name)) || suggestName() || '가족';
    var line = {
      role: role,
      at: lines[i].at || '',
      by: lines[i].by || null,
      by_name: lines[i].by_name || null,
      item_id: lines[i].item_id || null,
      name: lines[i].name || null,
      text: lines[i].text || '',
      done: done,
      done_by: done ? mine : null,
      done_color: done ? (me && typeof me.color_index === 'number' ? me.color_index : nextColorIndex()) : null
    };
    lines[i] = line;
    saveNotices(lines);              /* 화면 먼저, 서버에도 저장 */
    if (done && roleLines(role).every(function (l) { return !!l.done; })) {
      showToast(role === questRole ? '🎉 다 했어요!' : '🎉 To. ' + targetName(role) + ' 쪽지 모두 완료!');
    }
  }


  /* ---- 가족 공지 받기 (Realtime + 20초 조회) ---- */
  function startNoticeWatch() {
    stopNoticeWatch();
    renderNotice();
    loadNotices({ quiet: true });
    if (sb && house) {
      try {
        noticeChannel = sb.channel('findme-notices-' + house.id)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'house_notices', filter: 'house_id=eq.' + house.id },
            function () { loadNotices({ quiet: true }); })
          .subscribe(function () {});
      } catch (e) { noticeChannel = null; }
    }
    noticeTimer = setInterval(function () {
      if (document.hidden) return;
      loadNotices({ quiet: true });
    }, 20000);
  }
  function stopNoticeWatch() {
    if (noticeTimer) { clearInterval(noticeTimer); noticeTimer = null; }
    if (noticeChannel && sb) { try { sb.removeChannel(noticeChannel); } catch (e) {} }
    noticeChannel = null;
  }

  /* ---- 고치기 시트 ---- */
  /* 받는 사람 한 명의 지금 쪽지를 시트 줄로 */
  function rowsForRole(role) {
    return roleLines(role).slice(0, NOTICE_ROWS_MAX).map(function (l) {
      var r = { role: role, at: l.at || '', by: l.by || '', by_name: l.by_name || '',
                item_id: l.item_id || '', name: l.name || '', text: l.text || '',
                done: !!l.done, done_by: l.done_by || '', done_color: typeof l.done_color === 'number' ? l.done_color : null };
      r._orig = roleKeyOf(r);
      return r;
    });
  }
  /* 시트 맨 위 받는 사람 칩 — 마당 쪽지 카드가 숨겨져 있어도 여기서 바로 고를 수 있어요 */
  function renderSheetRoles() {
    var box = $('#sheetRoles');
    if (!box) return;
    var list = targetList();
    box.hidden = list.length <= 1;            /* 가족이 나 혼자면 칩 줄은 숨김 */
    if (box.hidden) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function (m) {
      var sel = m.key === editorRole;
      return '<button type="button" class="qrole' + (sel ? ' on' : '') + '" role="tab" aria-selected="' + (sel ? 'true' : 'false') + '"'
        + ' data-srole="' + esc(m.key) + '" aria-label="To. ' + esc(m.name) + '에게 쓰기">To. ' + esc(m.name) + '</button>';
    }).join('');
  }
  function paintSheetRoles() {
    var box = $('#sheetRoles');
    if (!box) return;
    targetList().forEach(function (m) {
      var b = box.querySelector('[data-srole="' + m.key + '"]');
      if (!b) return;
      var on = m.key === editorRole;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function paintEditorHead() {
    var meta = questMeta(editorRole);
    var h = $('#noticeTitle'); if (h) h.textContent = meta.edit + '에게 쓰기';
    var hint = $('#noticeHint');
    if (hint) hint.textContent = meta.all
      ? 'To. 가족 — 집안 모두 받아요(내 폰은 빼고). 물건 이름을 누르면 그 자리가 바로 열려요.'
      : 'To. ' + meta.name + ' — ' + meta.name + ' 폰에만 알림이 가요. 쪽지는 우리 집 가족 모두 볼 수 있어요.';
    paintSheetRoles();
  }
  /* 시트에서 받는 사람 바꾸기 — 쓰던 줄은 받는 사람별로 잠시 맡아 둡니다 */
  function setEditorRole(key) {
    if (!roleByKey(key) || key === editorRole) return;
    editorDrafts[editorRole] = noticeRows;
    editorRole = key;
    noticeRows = editorDrafts[key] ? editorDrafts[key] : rowsForRole(key);
    if (!noticeRows.length) noticeRows.push({ role: key, at: '', item_id: '', name: '', text: '', done: false, done_by: '', done_color: null });
    noticePickRow = -1;
    paintEditorHead();
    buildNoticeRows();
  }
  function openNoticeEditor(role) {
    if (!house) return;
    editorRole = roleByKey(role) ? role : (roleByKey(questRole) ? questRole : ALL_KEY);
    editorDrafts = {};
    noticeRows = rowsForRole(editorRole);
    if (!noticeRows.length) noticeRows.push({ role: editorRole, at: '', item_id: '', name: '', text: '', done: false, done_by: '', done_color: null });
    noticePickRow = -1;
    noticeOpen = true;
    paintEditorHead();
    renderSheetRoles();
    var foot = $('#noticeFoot');
    if (foot) { foot.hidden = noticesReady; foot.textContent = '지금은 이 기기에만 저장돼요'; }
    buildNoticeRows();
    openSheetEl($('#noticeWrap'));
    markRoleSeen(editorRole);
  }

  function closeNoticeEditor() {
    if (!noticeOpen) return;
    noticeOpen = false;
    noticePickRow = -1;
    var p = $('#noticePicker'); if (p) p.hidden = true;
    closeSheetEl($('#noticeWrap'));
  }

  function buildNoticeRows() {
    var box = $('#noticeRows');
    if (!box) return;
    box.innerHTML = noticeRows.map(function (r, i) {
      var it = r.item_id ? findItem(r.item_id) : null;
      var nm = (it && it.name) || r.name || '';
      var pick = nm
        ? '<button type="button" class="npick on" data-npick="' + i + '" title="고른 물건 바꾸기"><b>' + esc(nm) + '</b><i class="nx" aria-hidden="true">✕</i></button>'
        : '<button type="button" class="npick" data-npick="' + i + '"><span aria-hidden="true">📦</span> 물건 고르기</button>';
      return '<div class="nrow" data-row="' + i + '">'
        + '<span class="nnum">' + (i + 1) + '</span>'
        + '<div class="nrowbody"><div class="nrowtop">' + pick
          + (r.done ? '<span class="ndonehint">✅ ' + esc(r.done_by || '완료') + ' 완료</span>' : '')
        + '</div>'
          + '<input class="ntext" type="text" data-ntext="' + i + '" maxlength="40" value="' + esc(r.text || '') + '"'
          + ' placeholder="받는 사람에게 한마디 (예: 꺼내서 먹어)" aria-label="' + (i + 1) + '번 쪽지 내용" />'
        + '</div>'
        + '<button type="button" class="ndel" data-ndel="' + i + '" aria-label="' + (i + 1) + '번 줄 지우기">✕</button>'
        + '</div>';
    }).join('');
    var add = $('#noticeAddRow');
    if (add) add.disabled = noticeRows.length >= NOTICE_ROWS_MAX;
    renderNoticePicker();
  }

  function onNoticeRowsClick(e) {
    var del = e.target.closest('[data-ndel]');
    if (del) {
      var di = parseInt(del.getAttribute('data-ndel'), 10);
      noticeRows.splice(di, 1);
      if (!noticeRows.length) noticeRows.push({ role: questRole, at: '', item_id: '', name: '', text: '' });
      noticePickRow = -1;
      buildNoticeRows();
      return;
    }
    var pick = e.target.closest('[data-npick]');
    if (!pick) return;
    var i = parseInt(pick.getAttribute('data-npick'), 10);
    if (!noticeRows[i]) return;
    if (e.target.closest('.nx')) {           /* 고른 물건 빼기 */
      noticeRows[i].item_id = '';
      noticeRows[i].name = '';
      noticePickRow = -1;
      buildNoticeRows();
      return;
    }
    noticePickRow = (noticePickRow === i) ? -1 : i;
    renderNoticePicker();
  }

  function onNoticeRowsInput(e) {
    var t = e.target.closest('[data-ntext]');
    if (!t) return;
    var i = parseInt(t.getAttribute('data-ntext'), 10);
    if (noticeRows[i]) noticeRows[i].text = t.value;
  }

  function addNoticeRow() {
    if (noticeRows.length >= NOTICE_ROWS_MAX) return;
    noticeRows.push({ role: editorRole, at: '', item_id: '', name: '', text: '' });
    noticePickRow = -1;
    buildNoticeRows();
    var last = document.querySelector('#noticeRows [data-ntext="' + (noticeRows.length - 1) + '"]');
    if (last) last.focus();
  }

  function hideNoticePicker() {
    noticePickRow = -1;
    renderNoticePicker();
  }

  function renderNoticePicker() {
    var p = $('#noticePicker');
    if (!p) return;
    if (noticePickRow < 0) { p.hidden = true; p.innerHTML = ''; return; }
    p.hidden = false;
    var head = '<div class="npkhead"><span>' + (noticePickRow + 1) + '번 줄에 붙일 물건</span>'
      + '<button type="button" data-npick-close="1">닫기</button></div>';
    if (!items.length) {
      p.innerHTML = head + '<div class="npkempty">아직 등록한 물건이 없어요.<br />물건을 먼저 등록하면 여기에 보여요.</div>';
      return;
    }
    /* 물건 이름 태그만 — 방·세부 위치는 보여 주지 않고, 태그는 가로로 자연스럽게 줄바꿈 */
    p.innerHTML = head + '<div class="npkwrap">' + items.slice().sort(byCreated).map(function (it) {
      return '<button type="button" class="npk" data-npk="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' 붙이기">'
        + '<span class="npktag">' + esc(it.name) + '</span>'
        + '</button>';
    }).join('') + '</div>';
  }

  function onNoticePickerClick(e) {
    if (e.target.closest('[data-npick-close]')) { noticePickRow = -1; renderNoticePicker(); return; }
    var b = e.target.closest('[data-npk]');
    if (!b) return;
    var it = findItem(b.getAttribute('data-npk'));
    if (!it || noticePickRow < 0) return;
    noticeRows[noticePickRow].item_id = it.id;
    noticeRows[noticePickRow].name = it.name;
    noticePickRow = -1;
    buildNoticeRows();
  }

  /* ---- 가족 캐릭터 (엄마·아빠·아들·딸 네 얼굴) ----
     이름만 보고 자동으로 골라 두고, 마음에 안 들면 눌러서 바꿔요.
     고른 값은 lines 의 { kind:'role_art', arts:{ [user_id]: 'mom'|'dad'|'son'|'girl' } } 한 줄로 가족 모두에게 저장됩니다. */
  /* ---- 온보딩에서 고른 캐릭터는 집에 들어간 뒤 내 칩에 한 번만 씁니다 ---- */
  var PENDING_ART = 'findme_char_pending';
  function readPendingArt() { try { return localStorage.getItem(PENDING_ART) || ''; } catch (e) { return ''; } }
  function clearPendingArt() { try { localStorage.removeItem(PENDING_ART); } catch (e) {} }
  var obArt = '';
  function paintObChar() {
    var box = $('#obChar');
    if (!box) return;
    var typed = ($('#obMyName') && $('#obMyName').value) || '';
    var cur = memberArtOk(obArt) ? obArt : artFromName(typed, 0);
    box.innerHTML = MEMBER_ARTS.map(function (a) {
      var on = cur === a.id;
      return '<button type="button" class="rart' + (on ? ' on' : '') + '" data-obart="' + a.id + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + a.name + ' 캐릭터">'
        + roleFaceSvg(a.id) + '<span>' + a.name + '</span></button>';
    }).join('');
  }
  function ownPendingArt() {
    var a = readPendingArt();
    if (!a || !memberArtOk(a) || !house || !me || !noticesReady) return;
    if (roleArts[me.user_id]) { clearPendingArt(); return; }
    clearPendingArt();
    setMemberArt(me.user_id, a);
  }

  var faceSeq = 0;
  function roleFaceSvg(art, big) {
    var id = 'rf' + (++faceSeq);
    return '<svg class="rface' + (big ? ' big' : '') + '" data-role="' + art + '" viewBox="33 12 50 46" aria-hidden="true">'
      + roleArtClip(id) + roleArt(art, 'qart-body-' + id) + '</svg>';
  }
  function charPicker(key, name) {
    var cur = memberArt(key);
    var faces = MEMBER_ARTS.map(function (a) {
      var on = cur === a.id;
      return '<button type="button" class="rart' + (on ? ' on' : '') + '" data-char="' + esc(key) + '" data-art="' + a.id + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(name) + ' 캐릭터 ' + a.name + '">'
        + roleFaceSvg(a.id) + '<span>' + a.name + '</span></button>';
    }).join('');
    return '<div class="rfaces" role="group" aria-label="' + esc(name) + ' 캐릭터 고르기">' + faces + '</div>';
  }
  /* 캐릭터는 '우리 집 가족' 시트에서 내 것만 바꿉니다 (쪽지 시트의 🎨 칸은 없앰) */
  function withRoleArts(lines, arts) {
    var rest = (lines || []).filter(function (l) { return !isMetaLine(l); });
    return [{ kind: 'role_art', arts: arts }].concat(rest);
  }
  var charSaving = false;
  async function setMemberArt(key, art) {
    if (!house || !key || !memberArtOk(art) || charSaving) return;
    var next = {};
    for (var k in roleArts) if (Object.prototype.hasOwnProperty.call(roleArts, k)) next[k] = roleArts[k];
    next[key] = art;
    charSaving = true;
    try {
      var nm = questMeta(key).name;
      var ok = await saveNotices(withRoleArts(notices.lines, next), questRole);
      applyRoleArts();
      renderNotice();
      if (famOpen) { pickChar = true; renderFam(); }
      showToast(ok ? nm + ' 캐릭터를 바꿨어요' : '캐릭터를 이 기기에만 저장했어요');
    } finally {
      charSaving = false;
    }
  }
  function onCharPick(e) {
    var b = e.target.closest('[data-char]');
    if (!b) return;
    e.preventDefault();
    setMemberArt(b.getAttribute('data-char'), b.getAttribute('data-art'));
  }

  async function saveNoticeFromSheet() {
    if (!sb || !house) return;
    var role = editorRole;
    var meta = questMeta(role);
    var now = new Date().toISOString();
    /* 보낸 받는 사람의 쪽지를 마당에 바로 보이게 */
    if (questRole !== role) {
      questRole = role;
      try { localStorage.setItem(roleStoreKey(), role); } catch (e) {}
    }
    var lines = noticeRows.map(function (r) {
      var o = { role: role, at: r.at || '',
                by: r.by || (user ? user.id : null), by_name: r.by_name || myNickname(),
                item_id: r.item_id || null, name: r.name || null,
                text: String(r.text || '').replace(/\s+/g, ' ').trim(),
                done: !!r.done, done_by: r.done ? (r.done_by || null) : null,
                done_color: r.done ? (typeof r.done_color === 'number' ? r.done_color : null) : null };
      /* 새로 쓴 줄만 지금 시각·지금 쓴 사람 — 그대로 둔 줄은 처음 적힌 것을 지켜요 */
      if (!o.at || (r._orig && r._orig !== roleKeyOf(o))) { o.at = now; o.by = user ? user.id : null; o.by_name = myNickname(); }
      return o;
    }).filter(function (l) { return !!l.item_id || !!l.text; }).slice(0, NOTICE_MAX);
    var btn = $('#noticeSave');
    if (btn) btn.disabled = true;
    try {
      var ok = await saveNotices(mergeRoleLines(role, lines), role);
      closeNoticeEditor();
      var who = meta.all ? '가족' : meta.name;
      if (ok) showToast(lines.length ? who + '에게 쪽지를 보냈어요' : who + ' 쪽지를 지웠어요');
      else showToast(who + ' 쪽지를 이 기기에만 저장했어요');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* 지금 받는 사람의 줄만 갈아 끼우고 다른 사람 몫 줄은 그대로 둡니다 */
  function mergeRoleLines(role, roleLines_) {
    var all = notices.lines || [];
    var stamp = notices.updated_at || new Date().toISOString();
    var out = [], placed = false;
    for (var i = 0; i < all.length; i++) {
      var l = all[i];
      if (isMetaLine(l)) { out.push(l); continue; }          /* 캐릭터 설정 줄은 그대로 */
      if (roleOfLine(l) === role) {
        if (!placed) { out = out.concat(roleLines_); placed = true; }
        continue;
      }
      /* 예전 줄(role·at 이 없던 줄)에도 처음 적힌 시각을 붙여 둡니다 */
      out.push(l.at ? l : {
        role: roleOfLine(l), at: stamp, by: l.by || null, by_name: l.by_name || null,
        item_id: l.item_id || null, name: l.name || null, text: l.text || '',
        done: !!l.done, done_by: l.done_by || null,
        done_color: typeof l.done_color === 'number' ? l.done_color : null
      });
    }
    if (!placed) out = out.concat(roleLines_);
    return out;
  }

  async function saveNotices(lines, role) {
    var at = new Date().toISOString();
    var byName = (me && cleanName(me.display_name)) || suggestName() || '가족';
    var pushRole = role || questRole;
    var pushBefore = {};                 /* 저장 전 이 받는 사람의 쪽지 — 새 줄인지 비교용 */
    roleLines(pushRole).forEach(function (l) { pushBefore[questSign(l)] = 1; });
    notices = { lines: lines, updated_at: at, updated_by: user ? user.id : null, updated_by_name: byName };
    try { localStorage.setItem(noticeStoreKey(), JSON.stringify(notices)); } catch (e) {}
    applyRoleArts();
    renderNotice();
    if (!sb || !house) return false;
    try {
      var res = await sb.from('house_notices').upsert({
        house_id: house.id,
        lines: lines,
        updated_by: user ? user.id : null,
        updated_by_name: byName,
        updated_at: at
      }, { onConflict: 'house_id' }).select('house_id, lines, updated_at').single();
      if (res && res.error) throw res.error;
      noticesReady = true;
      if (res && res.data && res.data.updated_at) notices.updated_at = res.data.updated_at;
      var foot = $('#noticeFoot'); if (foot) foot.hidden = true;
      markRoleSeen(role || questRole);      /* 내가 쓴 쪽지는 새 쪽지가 아니에요 */
      renderNotice();
      notifyQuest(pushRole, lines, pushBefore);   /* 🔔 같은 집 다른 가족 폰으로 */
      return true;
    } catch (e) {
      var msg = String((e && (e.message || e.details)) || e || '');
      if (/house_notices|PGRST205|schema cache|does not exist/i.test(msg)) {
        noticesReady = false;
        var f = $('#noticeFoot'); if (f) f.hidden = false;
      }
      return false;
    }
  }

  /* ---------------------------------------------------------------- 시작 */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
