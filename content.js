/* UzRail Auto - Chrome kengaytmasi (content script)
   Sozlamalar sahifaning localStorage'ida saqlanadi. */
function GM_getValue(k, d) {
  try {
    var v = sessionStorage.getItem('urx_' + k);
    return v === null ? d : JSON.parse(v);
  } catch (e) { return d; }
}
function GM_setValue(k, v) {
  try { sessionStorage.setItem('urx_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
}

(function () {
  'use strict';

  var cfg = {
    n: GM_getValue('n', 1),
    on: GM_getValue('on', false),
    go: GM_getValue('go', true),
    book: GM_getValue('book', true),
    pax: GM_getValue('pax', []),
    names: GM_getValue('names', ''),
    watch: GM_getValue('watch', true),
    train: GM_getValue('train', ''),
    ref: GM_getValue('ref', 15),
    sig: GM_getValue('sig2', ''),
    depth: GM_getValue('depth', 4),
    kind: GM_getValue('kind', ''),
    cls: GM_getValue('cls', ''),
    zone: GM_getValue('zone', ''),
    max: GM_getValue('max', 0),
    auto: GM_getValue('auto', false),
    tag: GM_getValue('tag', ''),
    berth: GM_getValue('berth', ''),
    near: GM_getValue('near', true),
    split: GM_getValue('split', false),
    part: GM_getValue('part', false),
    route: GM_getValue('route', ''),
    date: GM_getValue('date', '')
  };
  // full - kiritilgan yo‘lovchilar soni, n - hozir bron qilinayotgani ("Alohida ham" rejimida kamroq bo‘lishi mumkin)
  var allPax = cfg.pax || [], allNames = cfg.names || '';
  cfg.full = cfg.n;
  function setK(k) {
    k = Math.max(1, Math.min(cfg.full, k));
    cfg.n = k;
    cfg.pax = allPax.slice(0, k);
    cfg.names = k < cfg.full ? allNames.split(',').slice(0, k).join(',') : allNames;
    GM_setValue('k', k);
  }
  if (cfg.part) setK(GM_getValue('k', cfg.full) || cfg.full);
  var st = {
    skip: {}, lastTrain: '', empty: 0,
    done: 0, clicked: [], tried: {}, finished: false, learning: false, lastHref: '',
    step: '', pk: 0, popen: false, tries: 0, btn: null, lastRef: 0, enteredAt: 0, pend: null, okM: 0, booked: false, pay: false, afterN: 0, afterAt: 0
  };

  if (!(cfg.ref >= 10)) cfg.ref = 15;
  // Sahifa qayta yuklansa ham taymer saqlanib qoladi
  try { st.lastRef = Number(sessionStorage.getItem('urx_lastRef')) || 0; } catch (e) { /* ignore */ }

  var IC = {
    train: '<rect x="5" y="2.5" width="14" height="15" rx="3.5"/><path d="M5 11h14"/><path d="M12 2.5V11"/><circle cx="8.6" cy="14.2" r=".9" fill="currentColor" stroke="none"/><circle cx="15.4" cy="14.2" r=".9" fill="currentColor" stroke="none"/><path d="M8 17.5L6 21.5M16 17.5l2 4M9 21.5h6"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    card: '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>'
  };
  function ic(n, sz, sw) {
    return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) +
      '" stroke-linecap="round" stroke-linejoin="round" style="display:block;margin:0;padding:0">' + IC[n] + '</svg>';
  }

  var CSS =
    '#urx{position:fixed;left:12px;top:90px;z-index:2147483647;font:13px/1.4 "Segoe UI",system-ui,sans-serif;color:#fff}' +
    '#urx *{box-sizing:border-box}' +
    '#urx .dock{width:52px;padding:8px 0;border-radius:18px;display:flex;flex-direction:column;align-items:center;gap:7px;background:linear-gradient(180deg,rgba(28,30,76,.97),rgba(58,24,84,.97));border:1px solid rgba(255,255,255,.18);box-shadow:0 14px 34px rgba(20,10,60,.55)}' +
    '#urx .logo{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#6a5cff,#ff5fa8);box-shadow:0 4px 14px rgba(255,95,168,.5);position:relative;color:#fff}' +
    '#urx .led{position:absolute;right:-3px;top:-3px;width:11px;height:11px;border-radius:50%;background:#35e08f;border:2px solid #1c1e4c}' +
    '#urx .ring{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:800;position:relative;color:#fff;background:conic-gradient(#8ab4ff var(--p,0%),rgba(255,255,255,.12) 0)}' +
    '#urx .ring:before{content:"";position:absolute;inset:3px;border-radius:50%;background:#252356}' +
    '#urx .ring span{position:relative;display:grid;place-items:center}' +
    '#urx .sep{width:24px;height:1px;background:rgba(255,255,255,.16)}' +
    '#urx .stps{display:flex;flex-direction:column;align-items:center}' +
    '#urx .s{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-size:10px;font-weight:700;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);color:#9aa2d6}' +
    '#urx .s.done{background:#35e08f;border-color:transparent;color:#08321f}' +
    '#urx .s.on{background:linear-gradient(135deg,#6a5cff,#ff5fa8);border-color:transparent;color:#fff;box-shadow:0 0 0 4px rgba(255,95,168,.28)}' +
    '#urx .l{width:2px;height:7px;background:rgba(255,255,255,.18)}#urx .l.done{background:#35e08f}' +
    '#urx .b{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;background:rgba(255,255,255,.1);color:#fff;border:0;padding:0;margin:0;cursor:pointer;outline:0}' +
    '#urx .b:hover{background:rgba(255,255,255,.22)}' +
    '#urx .b.main{background:linear-gradient(135deg,#6a5cff,#ff5fa8);box-shadow:0 6px 14px rgba(130,80,255,.45)}' +
    '#urx .tip{display:none;position:absolute;left:62px;top:44px;min-width:170px;max-width:260px;padding:8px 12px;border-radius:12px;background:#1a1c46;border:1px solid rgba(255,255,255,.2);font-size:12px;font-weight:600;box-shadow:0 10px 24px rgba(0,0,0,.4)}' +
    '#urx .dock:hover + .tip,#urx.show .tip{display:block}' +
    '#urx.open .tip{display:none!important}' +
    '#urx .fly{display:none;position:absolute;left:62px;top:0;width:280px;max-width:calc(100vw - 86px);max-height:calc(100vh - 110px);overflow:auto;padding:12px 14px;border-radius:16px;background:#1a1c46;border:1px solid rgba(255,255,255,.2);box-shadow:0 12px 28px rgba(0,0,0,.45);font-size:13px}' +
    '#urx.open .fly{display:block}' +
    '#urx .fly h4{font-size:13px;color:#ff9cca;margin:10px 0 2px;padding-top:8px;border-top:1px solid rgba(255,255,255,.18)}' +
    '#urx .fly label{display:flex;align-items:center;gap:8px;margin:6px 0;color:#e2e6ff;cursor:pointer}' +
    '#urx .fly label.r{justify-content:space-between}' +
    '#urx .fly input[type=checkbox]{width:17px;height:17px;margin:0}' +
    '#urx .fly input:not([type=checkbox]),#urx .fly select{width:160px;height:32px;padding:4px 8px;border:0;border-radius:8px;background:#fff;color:#000;font-size:13px}';

  var panel = document.createElement('div');
  panel.id = 'urx';
  panel.style.display = 'none';
  panel.innerHTML =
    '<style>' + CSS + '</style>' +
    '<div class="dock">' +
      '<div class="logo">' + ic('train', 20) + '<span class="led" id="ur_led"></span></div>' +
      '<div class="ring" id="ur_ring"><span id="ur_rt">--</span></div>' +
      '<div class="sep"></div>' +
      '<div class="stps" id="ur_steps"></div>' +
      '<div class="sep"></div>' +
      '<button class="b main" id="ur_pp" title="To\u2018xtatish / boshlash">' + ic('pause', 17) + '</button>' +
      '<button class="b" id="ur_learn" title="Joyni o\u2018rgatish">' + ic('target', 17) + '</button>' +
      '<button class="b" id="ur_cfg" title="Sozlamalar">' + ic('sliders', 17) + '</button>' +
    '</div>' +
    '<div class="tip"><div id="ur_msg">Tayyor</div></div>' +
    '<div class="fly">' +
      '<label class="c"><input type="checkbox" id="ur_on"> Yoqilgan</label>' +
      '<h4>1. Poyezd</h4>' +
      '<label class="c"><input type="checkbox" id="ur_watch"> Joy chiqishini kuzatish</label>' +
      '<label class="r"><span>Turi</span><select id="ur_kind"><option value="">Hammasi</option><option value="afrosiyob|afrosiyab">Afrosiyob</option><option value="sharq">Sharq</option><option value="nasaf">Nasaf</option></select></label>' +
      '<label class="r"><span>Raqami</span><input id="ur_train" placeholder="hammasi"></label>' +
      '<label class="r"><span>Yangilash</span><select id="ur_ref"><option value="10">10 s</option><option value="15">15 s</option><option value="20">20 s</option><option value="30">30 s</option></select></label>' +
      '<label class="c"><input type="checkbox" id="ur_auto"> Topilsa o\u2018zi kirsin</label>' +
      '<h4>2. Vagon va narx</h4>' +
      '<label class="r"><span>Vagon</span><select id="ur_cls"><option value="">Hammasi</option><option value="plaskart">Plaskart</option><option value="kupe">Kupe</option><option value="sv">SV</option><option value="o.rindiq">O\u2018rindiqli</option><option value="ekonom">Ekonom</option><option value="biznes">Biznes</option><option value="vip">VIP</option></select></label>' +
      '<label class="r"><span>Narx, gacha</span><input id="ur_max" type="number" min="0" step="10000" placeholder="cheksiz"></label>' +
      '<h4>3. Joy va yo\u2018lovchi</h4>' +
      '<label class="r"><span>Joylar soni</span><select id="ur_n"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></select></label>' +
      '<label class="r"><span>Yo\u2018lovchilar</span><input id="ur_names" placeholder="FAMILIYA ISM, ..."></label>' +
      '<label class="r"><span>O\u2018rin (kupe, plaskart)</span><select id="ur_berth"><option value="">Farqi yo\u2018q</option><option value="low">Pastki (toq)</option><option value="up">Yuqori (juft)</option></select></label>' +
      '<label class="c"><input type="checkbox" id="ur_near"> Joylar yonma-yon bo\u2018lsin</label>' +
      '<div id="ur_pinbox"></div>' +
      '<label class="c"><input type="checkbox" id="ur_go"> Joy tanlangach davom etsin</label>' +
      '<label class="c"><input type="checkbox" id="ur_book"> Joylarni band qilsin</label>' +
      '<label class="r"><span>To\u2018lov signali</span><select id="ur_tune"><option value="ring">1. Qo\u2018ng\u2018iroq</option><option value="siren">2. Sirena</option><option value="fast">3. Tez signal</option><option value="melody">4. Musiqali</option></select></label>' +
      '<label class="c"><button type="button" id="ur_test">Eshitish</button><button type="button" id="ur_stop">Eslatmalarni o\u2018chirish</button></label>' +
      '<label class="c"><button type="button" id="ur_tg">Telegramni sozlash</button></label>' +
      '<label class="c"><button type="button" id="ur_diag">Sxema kodini nusxalash</button></label>' +
    '</div>';
  document.documentElement.appendChild(panel);
  try { console.log('UzRail Auto yuklandi'); } catch (e) { /* ignore */ }

  var $ = function (id) { return panel.querySelector('#' + id); };
  var msg = $('ur_msg');
  $('ur_on').checked = cfg.on;
  $('ur_go').checked = cfg.go;
  $('ur_book').checked = cfg.book;
  $('ur_n').value = String(cfg.n);
  $('ur_names').value = cfg.names;
  $('ur_watch').checked = cfg.watch;
  $('ur_train').value = cfg.train;
  $('ur_ref').value = String(cfg.ref);
  $('ur_kind').value = cfg.kind;
  $('ur_cls').value = cfg.cls;
  $('ur_max').value = cfg.max || '';
  $('ur_auto').checked = cfg.auto;
  $('ur_berth').value = cfg.berth;
  $('ur_near').checked = cfg.near;
  // JSHSHIR kengaytmaning o‘z xotirasida saqlanadi (sayt localStorage'ida emas)
  cfg.pins = '';
  function drawPins() {
    var box = $('ur_pinbox'), vals = cfg.pins.split(',');
    box.innerHTML = '';
    for (var i = 0; i < cfg.n; i++) {
      var l = document.createElement('label'); l.className = 'r';
      l.innerHTML = '<span></span><input type="password" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="Bo\u2018sh = to\u2018liq narx">';
      l.firstChild.textContent = (i + 1) + '-yo\u2018lovchi JSHSHIR';
      l.lastChild.value = vals[i] || '';
      l.lastChild.oninput = savePins;
      box.appendChild(l);
    }
  }
  function savePins() {
    cfg.pins = [].slice.call($('ur_pinbox').querySelectorAll('input')).map(function (x) { return x.value.replace(/\s/g, ''); }).join(',');
    try { chrome.storage.local.set({ pins: cfg.pins }); } catch (e) { /* ignore */ }
    resetDisc(); st.finished = false;
  }
  // Yangi oynada maydonlar bo‘sh ochiladi; shu oynada sahifa yangilansa, saqlanib qoladi
  var again = false;
  try { again = !!sessionStorage.getItem('urx_open'); sessionStorage.setItem('urx_open', '1'); } catch (e) { /* ignore */ }
  try {
    if (again) chrome.storage.local.get('pins', function (r) { cfg.pins = (r && r.pins) || ''; drawPins(); });
    else chrome.storage.local.set({ pins: '' });
  } catch (e) { /* ignore */ }
  drawPins();
  var tipTimer = null;
  function showTip(ms) {
    panel.classList.add('show');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { panel.classList.remove('show'); }, ms || 6000);
  }

  var actx = null;
  function unlockAudio() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (err) { /* ignore */ }
    try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (err2) { /* ignore */ }
  }
  document.addEventListener('click', unlockAudio, true);
  // Saytda to‘lov bekor qilinsa (tasdiq oynasi yopilgach) ilovaga qaytamiz
  var cancelT = null;
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest('button,a,[role="button"],label');
    var t = el ? (el.textContent || '').trim() : '';
    if (!t || t.length > 40 || sessionStorage.getItem('urx_paying') !== '1') return;
    // Bekor qilish tasdiqlandi: sayt ko‘rinib turmasin, darhol ilovaga qaytamiz
    if (cancelT && /^(ha($|[ ,])|да($|[ ,])|yes|tasdiq|подтверд)/i.test(t)) {
      clearInterval(cancelT); cancelT = null;
      sessionStorage.removeItem('urx_paying'); sessionStorage.removeItem('urx_payat'); send({ type: 'paycancel' }); return;
    }
    if (cancelT && /^(yo.?q|нет|no|yopish|закрыть|orqaga|назад)/i.test(t)) { clearInterval(cancelT); cancelT = null; return; }
    if (cancelT || !/bekor qil|отмен|cancel/i.test(t)) return;
    var quiet = 0;
    cancelT = setInterval(function () {
      var open = [].some.call(document.querySelectorAll('.modal.show,.cdk-overlay-pane,[role="dialog"],[role="alertdialog"],.swal2-popup'), function (d) { return d.offsetParent !== null || d.getClientRects().length; });
      quiet = open ? 0 : quiet + 1;
      if (quiet < 3) return;
      clearInterval(cancelT); cancelT = null;
      sessionStorage.removeItem('urx_paying'); sessionStorage.removeItem('urx_payat');
      send({ type: 'paycancel' });
    }, 250);
  }, true);
  function send(m) { try { chrome.runtime.sendMessage(m); } catch (e) { /* ignore */ } }
  // Bron vaqti: joy/poyezd ko‘ringan paytdan to‘lov oynasi chiqqan paytgacha
  function bookSecs(end) {
    try {
      var found = +sessionStorage.getItem('urx_foundAt') || 0, seat = +sessionStorage.getItem('urx_seatAt') || 0;
      var from = found && (!seat || (seat >= found && seat - found < 60000)) ? found : seat;
      if (from && end - from < 600000) return ((end - from) / 1000).toFixed(2);
    } catch (e) { /* ignore */ }
    return '';
  }
  function payAlert() {
    // Bron bo‘ldi: shu oynadagi kuzatuv va avtomatika to‘liq o‘chadi
    ['on', 'watch', 'auto'].forEach(function (k) { cfg[k] = false; GM_setValue(k, false); });
    var t = '';
    try { t = sessionStorage.getItem('urx_train') || ''; } catch (e) { /* ignore */ }
    var all = t + '\n' + textOf(document.body);
    var pick = function (re) { return (all.match(re) || [])[0] || ''; };
    var x = st.info || {};
    var secs = bookSecs(st.shownAt || Date.now());
    st.shownAt = 0;
    try { sessionStorage.removeItem('urx_foundAt'); sessionStorage.removeItem('urx_seatAt'); } catch (e) { /* ignore */ }
    try { sessionStorage.setItem('urx_paying', '1'); } catch (e) { /* ignore */ }
    send({ type: 'pay', tune: cfg.tune, start: st.bookAt || Date.now(), info: {
      train: pick(/(?:^|\s)\d{3}[ ]?[A-ZА-ЯЎ](?=\s|$)/m).trim(), date: pick(/\d{2}\.\d{2}\.\d{4}/),
      time: (t.match(/\b\d{2}:\d{2}\b/g) || [])[0] || '', arrive: (t.match(/\b\d{2}:\d{2}\b/g) || [])[1] || '', car: x.car || savedCar() || parseCar(all), seats: (x.seats || []).join(', '),
      cars: savedCars(), ctype: (savedCars()[parseInt(x.car || savedCar(), 10)] || [])[0] || '', code: (savedCars()[parseInt(x.car || savedCar(), 10)] || [])[1] || '',
      n: cfg.n, disc: st.discN || 0, secs: secs, names: x.names, price: (st.price || '').trim()
    } });
    showTip(9000);
  }
  // Log, xabar va Telegramga token, JSHSHIR va hujjat raqami tushmasin
  function redact(t) {
    return String(t)
      .replace(/Bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]*/gi, '***')
      .replace(/\d{14}/g, '***')
      .replace(/(^|[^A-Za-zА-Яа-я0-9])(?:[IVX]{1,4}-?)?[A-Za-zА-Яа-я]{2}[ -]?\d{6,8}(?!\d)/g, '$1***')
      .replace(/\d{9,}/g, '***');
  }
  function why(t) {
    send({ type: 'why', text: redact('Bron qilinmadi: ' + t.replace('\u26A0 ', '')), log: steps().map(redact) });
  }
  // Har bir qadam: topilgandan beri o‘tgan vaqt va oldingi qadam qancha turgani
  function steps() {
    var out = [];
    try {
      var a = JSON.parse(sessionStorage.getItem('urx_log') || '[]'), from = +sessionStorage.getItem('urx_foundAt') || 0;
      var at = a.map(function (x) { return parseFloat(x); });
      out = a.map(function (x, i) {
        var end = i + 1 < a.length ? at[i + 1] : from ? (Date.now() - from) / 1000 : at[i];
        return (i + 1) + ') ' + x.replace(/^[\d.]+s /, '') + ': ' + Math.max(0, end - at[i]).toFixed(1) + ' s';
      });
    } catch (e) { /* ignore */ }
    return out;
  }
  // Joy topilgandan keyingi har bir qadam vaqti
  function step_(t) {
    try {
      var from = +sessionStorage.getItem('urx_foundAt') || 0;
      if (!from || Date.now() - from > 180000) return;
      var a = JSON.parse(sessionStorage.getItem('urx_log') || '[]');
      a.push(((Date.now() - from) / 1000).toFixed(1) + 's ' + t);
      sessionStorage.setItem('urx_log', JSON.stringify(a.slice(-25)));
    } catch (e) { /* ignore */ }
  }
  function siteOk(since) { try { return +sessionStorage.getItem('urx_apiOk') >= since; } catch (e) { return false; } }
  function notify(text, times) {
    text = redact(text);
    send({ type: 'tg', text: text });
    showTip(9000);
    try {
      if (window.Notification && Notification.permission === 'granted') new Notification('UzRail', { body: text });
    } catch (err) { /* ignore */ }
    var old = document.title, n = 0;
    var iv = setInterval(function () {
      document.title = (n++ % 2) ? old : '\u26A1 ' + text;
      if (n > 20) { clearInterval(iv); document.title = old; }
    }, 700);
  }
  var wl = null;
  function keepAwake() {
    try {
      if (wl || !navigator.wakeLock || document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(function (l) {
        wl = l;
        l.addEventListener('release', function () { wl = null; });
      }, function () { /* ignore */ });
    } catch (err) { /* ignore */ }
  }
  function say(t) { t = redact(t); if (msg.textContent !== t) { msg.textContent = t; step_(t); } }
  function put(el, html) { if (el.urxHtml !== html) { el.urxHtml = html; el.innerHTML = html; } }
  function resetRun() { try { sessionStorage.removeItem('urx_car'); } catch (e) { /* ignore */ } st.kept = []; st.splitNow = false; st.shortAt = 0; st.formAt = 0; st.fillAt = 0; st.waitAt = 0; st.how = ''; st.startAt = 0; st.pickedAt = 0; st.car = null; st.tabbed = false; st.noCar = 0; st.triedCars = []; st.badSeats = []; st.mine = {}; st.lastSeat = null; st.done = 0; st.clicked = []; st.tried = {}; st.finished = false; st.pk = 0; st.popen = false; st.tries = 0; resetDisc(); }
  function resetDisc() { st.dk = 0; st.ds = 0; st.dt = 0; st.okClicked = false; st.discN = 0; }

  function setOn(v) {
    if (v) { window.__urxStop = ''; GM_setValue('stop', ''); }
    cfg.on = v; GM_setValue('on', v); $('ur_on').checked = v; setChk(0);
    say(v ? 'Yoqildi' : 'To\u2018xtatilgan: davom etish uchun \u25B6 ni bosing'); showTip(8000);
    resetRun(); st.usedSplit = []; st.booked = false; st.pend = null; st.pay = false;
  }
  $('ur_on').onchange = function () { setOn(this.checked); };
  $('ur_pp').onclick = function () { setOn(!cfg.on); };
  $('ur_cfg').onclick = function () { panel.classList.toggle('open'); };
  $('ur_berth').onchange = function () { cfg.berth = this.value; GM_setValue('berth', cfg.berth); };
  $('ur_near').onchange = function () { cfg.near = this.checked; GM_setValue('near', cfg.near); };
  $('ur_tg').onclick = function () { send({ type: 'options' }); };
  $('ur_go').onchange = function () { cfg.go = this.checked; GM_setValue('go', cfg.go); };
  $('ur_book').onchange = function () { cfg.book = this.checked; GM_setValue('book', cfg.book); };
  $('ur_n').onchange = function () { cfg.n = parseInt(this.value, 10); GM_setValue('n', cfg.n); drawPins(); savePins(); resetRun(); };
  $('ur_names').onchange = function () { cfg.names = this.value; GM_setValue('names', cfg.names); resetRun(); };
  $('ur_watch').onchange = function () { cfg.watch = this.checked; GM_setValue('watch', cfg.watch); st.lastRef = 0; };
  $('ur_train').onchange = function () { cfg.train = this.value; GM_setValue('train', cfg.train); };
  $('ur_ref').onchange = function () {
    cfg.ref = parseInt(this.value, 10) || 15;
    GM_setValue('ref', cfg.ref);
  };
  $('ur_auto').onchange = function () { cfg.auto = this.checked; GM_setValue('auto', cfg.auto); st.told = false; };
  $('ur_kind').onchange = function () { cfg.kind = this.value; GM_setValue('kind', cfg.kind); };
  $('ur_cls').onchange = function () { cfg.cls = this.value; GM_setValue('cls', cfg.cls); resetRun(); };
  $('ur_max').onchange = function () { cfg.max = parseInt(this.value, 10) || 0; GM_setValue('max', cfg.max); resetRun(); };
  try { cfg.tune = localStorage.getItem('urx_tune2') || 'melody'; } catch (e) { cfg.tune = 'melody'; }
  $('ur_tune').value = cfg.tune;
  $('ur_tune').onchange = function () { cfg.tune = this.value; try { localStorage.setItem('urx_tune2', cfg.tune); } catch (e) { /* ignore */ } };
  $('ur_test').onclick = function () { send({ type: 'test', tune: cfg.tune }); };
  $('ur_stop').onclick = function () { send({ type: 'stop' }); say('Eslatmalar o\u2018chirildi'); showTip(4000); };
  $('ur_diag').onclick = function () {
    var svg = document.querySelector('svg.train-wagon') ||
      [].slice.call(document.querySelectorAll('svg')).filter(function (x) { return !panel.contains(x); })
        .sort(function (a, b) { return b.outerHTML.length - a.outerHTML.length; })[0];
    var text = 'v6.1 joylar=' + mapSeats().length + ' vagonlar=' + document.querySelectorAll('.cars__card').length +
      ' msg=' + msg.textContent + '\n' + carList().slice(0, 3).map(function (c) { return c.outerHTML.slice(0, 500); }).join('\n') +
      '\n' + (mapSeats().length ? mapSeats().filter(function (x, i) { return i % 7 === 0; }).slice(0, 5).map(function (x) { return x.id + ' ' + look(x); }).join('\n') + '\n' : '') + (svg ? svg.outerHTML.slice(0, 3000) : 'svg yo\u2018q');
    text = 'ochiq=' + JSON.stringify(current()) + ' ' + text;
    navigator.clipboard.writeText(text).then(function () { say('Nusxalandi. Chatga qo\u2018ying'); showTip(6000); },
      function () { console.log(text); say('Nusxalanmadi, konsolga yozildi'); showTip(6000); });
  };
  $('ur_learn').onclick = function () {
    st.learning = true;
    panel.classList.remove('open');
    say('Sxemadan bitta BO\u2018SH joyni bir marta bosing');
    showTip(12000);
  };

  window.__urxCmd = function (c) { if (c === 'learn') $('ur_learn').onclick(); };
  function cls(e) {
    var c = e.getAttribute('class');
    if (!c || typeof c !== 'string') return '';
    return c.split(/\s+/).filter(function (t) {
      return t && !/hover|active|focus|press|select|highlight|ripple|checked/i.test(t);
    }).join(' ');
  }
  function chain(el, depth) {
    var s = [], e = el;
    for (var i = 0; i < depth && e && e !== document.body; i++) {
      s.push(e.localName + '|' + cls(e));
      e = e.parentElement;
    }
    return s.join('>');
  }
  function countMatch(tag, sg, d) {
    return [].slice.call(document.querySelectorAll(tag)).filter(function (x) {
      return !panel.contains(x) && visible(x) && chain(x, d) === sg;
    }).length;
  }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function seq(t, cx, cy) {
    ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (n) {
      var down = (n === 'pointerdown' || n === 'mousedown');
      var o = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0, buttons: down ? 1 : 0 };
      var ev;
      if (n.indexOf('pointer') === 0 && window.PointerEvent) {
        o.pointerId = 1; o.pointerType = 'mouse'; o.isPrimary = true;
        ev = new PointerEvent(n, o);
      } else {
        ev = new MouseEvent(n, o);
      }
      t.dispatchEvent(ev);
    });
  }
  function fire(el, m) {
    m = m || 0;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (err) { /* ignore */ }
    var r = el.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var t;
    if (m === 1 && typeof el.click === 'function') { el.click(); return; }
    if (m === 2) t = el;
    else if (m === 3) t = el.closest('g,button,[role=button],label,li') || el.parentElement || el;
    else if (m === 4) t = (el.parentElement && el.parentElement.parentElement) || el;
    else t = document.elementFromPoint(cx, cy) || el;
    seq(t, cx, cy);
  }
  function rawState(el) {
    var s = [(el.outerHTML || '').slice(0, 600)], e = el.parentElement;
    for (var i = 0; i < 3 && e; i++) { s.push(e.getAttribute('class') || ''); e = e.parentElement; }
    return s.join('|');
  }
  function leafMatch(re, sel, maxLen) {
    var all = [].slice.call(document.querySelectorAll(sel)).filter(function (e) {
      return re.test(e.textContent) && e.textContent.length < maxLen && visible(e) && !panel.contains(e);
    });
    return all.filter(function (e) {
      return !all.some(function (o) { return o !== e && e.contains(o); });
    });
  }
  function freeSeats() {
    return [].slice.call(document.querySelectorAll(cfg.tag)).filter(function (e) {
      return !panel.contains(e) && visible(e) && st.clicked.indexOf(e) < 0 && chain(e, cfg.depth) === cfg.sig;
    });
  }
  // Sxemadagi bosiladigan raqamli joylar (o‘rgatish shart emas)
  function autoSeats() {
    var wg = wagons().map(function (w) { return w.el; });
    return [].slice.call(document.querySelectorAll('button,div,span,a,li,td,text,tspan,p')).filter(function (e) {
      if (!/^\s*\d{1,3}\s*$/.test(e.textContent) || panel.contains(e) || !visible(e)) return false;
      if (e.querySelector('button,div,span,a,li,td,p,tspan')) return false;
      var box = e.getBoundingClientRect();
      if (box.width > 70 || box.height > 70) return false;
      if (getComputedStyle(e).cursor !== 'pointer') return false;
      if (e.closest('nav,header,footer,[class*=pagination],[class*=calendar],[class*=datepicker]')) return false;
      for (var x = e, i = 0; x && i < 4; i++, x = x.parentElement) {
        if (x.disabled || x.getAttribute('aria-disabled') === 'true' ||
            /disabled|busy|occupied|sold|reserved|unavailable/i.test(x.getAttribute('class') || '')) return false;
      }
      return !wg.some(function (w) { return w.contains(e); }) && st.clicked.indexOf(e) < 0;
    });
  }
  function wagons() {
    return leafMatch(/\d+\s*vagon/i, 'div,button,a,li', 70).map(function (e) {
      var n = (e.textContent.match(/(\d+)\s*vagon/i) || [])[1];
      var j = parseInt((e.textContent.replace(/.*vagon/i, '').match(/(\d+)\s*joy/i) || [])[1], 10) || 0;
      return { el: e, n: n, j: j };
    });
  }
  // Vagon turlari: saytdagi turli yozilishlar (lotin/kirill, plaskart/platskart)
  var TYPES = {
    'plaskart': /pla(s|ts|tz|c)kart|плацкарт/i,
    'kupe': /kupe|купе/i,
    'sv': /(^|[^a-zа-яё])(sv|св|lyuks|люкс)(?![a-zа-яё])/i,
    'o.rindiq': /o.rindiq|сидяч/i,
    'yumshoq': /yumshoq|мягк/i,
    'umumiy': /umumiy|общи/i,
    'ekonom': /ekonom|econom|эконом/i,
    'biznes': /biznes|business|бизнес/i,
    'vip': /(^|[^a-zа-яё])(vip|вип)(?![a-zа-яё])/i
  };
  function typesIn(t) { return Object.keys(TYPES).filter(function (k) { return TYPES[k].test(t); }); }
  function textOf(e) { return e.innerText || e.textContent || ''; }
  function carList() {
    var cars = [].slice.call(document.querySelectorAll('.cars__card'));
    return cars.length ? cars : wagons().map(function (w) { return w.el; });
  }
  // Ochiq vagon sxema ustidagi yozuvdan olinadi: "09 vagon" va "Plaskartli, 3П"
  function current() {
    var lines = textOf(document.body).split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    var re = /^(pla\S*kart\S*|kupe|sv|lyuks|o.rindiqli|yumshoq\S*|umumiy|мягк\S*|общ\S*|ekonom\S*|biznes\S*|vip|плацкарт\S*|купе|св|сидяч\S*)\s*,\s*\S{1,6}$/i;
    for (var i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      var n = parseCar(lines[i - 1] || '');
      return { type: typesIn(lines[i].split(',')[0])[0] || '', n: n ? +n : null, code: lines[i].split(',')[1].trim() };
    }
    return { type: '', n: null, code: '' };
  }
  function parseCar(t) {
    var m = String(t).match(/(\d{1,2})\s*-?\s*(?:vagon|вагон)/i) || String(t).match(/(?:vagon|вагон)\s*(?:raqami)?\s*[:№#]?\s*(\d{1,2})(?!\d|\s*(?:ta|joy))/i);
    return m ? +m[1] : null;
  }
  function carNo(card) { return card ? parseCar(textOf(card)) : null; }
  // Ochiq vagon raqami joy tanlanayotganda eslab qolinadi: keyingi sahifalarda u ko‘rinmaydi
  function rememberCar() {
    var n = current().n || (st.car !== null ? carNo(carList()[st.car]) : null);
    if (n) try {
      sessionStorage.setItem('urx_car', n);
      var cur = current();
      if (cur.type) { var m = savedCars(); m[n] = [cur.type, cur.code]; sessionStorage.setItem('urx_cars', JSON.stringify(m)); }
    } catch (e) { /* ignore */ }
  }
  function savedCars() { try { return JSON.parse(sessionStorage.getItem('urx_cars')) || {}; } catch (e) { return {}; } }
  function savedCar() { try { return +sessionStorage.getItem('urx_car') || null; } catch (e) { return null; } }
  // Saytda ekonom/biznes/VIP alohida yozilmaydi: hammasi "O‘rindiqli", farqi narxda
  var SEATED = ['ekonom', 'biznes', 'vip'];
  function priceOf(card) {
    var pr = textOf(card).match(/(\d{1,3}(?:[ \u00a0,.]\d{3})+|\d{4,})\s*(so.?m|sum|uzs|сум)/i);
    return pr ? +pr[1].replace(/\D/g, '') : 0;
  }
  // Ekonom = eng arzon, VIP = eng qimmat, Biznes = ikkinchi daraja
  function levelOk(card) {
    var cur = current();
    if (SEATED.indexOf(cfg.cls) < 0 || cur.type !== 'o.rindiq') return true;
    var lv = carList().map(priceOf).filter(function (p, i, a) { return p && a.indexOf(p) === i; })
      .sort(function (a, b) { return a - b; });
    if (lv.length > 1) return priceOf(card) === lv[cfg.cls === 'ekonom' ? 0 : cfg.cls === 'biznes' ? 1 : lv.length - 1];
    // Bitta narx bo‘lsa, kodga qaraladi: 2... = ekonom, 1... = yuqori sinf
    return cur.code.charAt(0) === (cfg.cls === 'ekonom' ? '2' : '1');
  }
  function carOk(card) {
    return !(cfg.max && priceOf(card) > cfg.max) && levelOk(card);
  }
  function clsList() { return cfg.cls ? cfg.cls.split(',') : []; }
  function clsMatch(names) {
    var l = clsList();
    return !l.length || l.some(function (k) { return names.indexOf(k) >= 0 || (SEATED.indexOf(k) >= 0 && names.indexOf('o.rindiq') >= 0); });
  }
  function apiOk(type) {
    var l = clsList().filter(function (k) { return APICAR[k]; });
    return !l.length || l.some(function (k) { return APICAR[k].test(type); });
  }
  // Qaysi tur tugmasi ochilishi kerak (bir nechta tur tanlansa navbat bilan)
  function wanted() {
    var l = clsList();
    if (l.length > 1) {
      var have = l.filter(typeTab);
      return have.length ? have[(st.ti || 0) % have.length] : (l.indexOf(current().type) >= 0 ? current().type : l[0]);
    }
    if (SEATED.indexOf(cfg.cls) >= 0 && !typeTab(cfg.cls) && (current().type === 'o.rindiq' || typeTab('o.rindiq'))) return 'o.rindiq';
    return cfg.cls;
  }
  // Yuqoridagi tur tugmasi: "PLASKARTLI: 260 ta joy"
  function typeTab(type) {
    return leafMatch(/^\s*[^:,\d]{2,20}:/, 'button,a,li,div,span', 90).filter(function (e) {
      return !e.closest('.cars__card') && typesIn(e.textContent.split(':')[0]).indexOf(type) >= 0;
    })[0];
  }
  // Kartadagi bo‘sh joylar soni yetarlimi (soni yozilmagan bo‘lsa, ochib tekshiriladi)
  function hasRoom(card) {
    var m = textOf(card).replace(/[\s\S]*vagon/i, '').match(/(\d+)\s*(?:ta\s*)?(?:bo.sh\s*)?joy/i);
    var places = apiPlaces(carNo(card));
    if (places) return places.length >= (st.splitNow ? 1 : cfg.n);
    return carOk(card) && (!m || +m[1] >= (st.splitNow ? 1 : cfg.n));
  }
  // Bu poyezdda mos joy yo‘q: ro‘yxatga qaytib, boshqa poyezdni kutamiz
  function canSplit() {
    var off = false;
    try { off = !!sessionStorage.getItem('urx_nosplit'); } catch (e) { /* ignore */ }
    return cfg.split && cfg.n > 1 && !off;
  }
  function giveUp(text) {
    // Bir nechta tur tanlangan bo'lsa, avval keyingi turdagi vagonlar tekshiriladi
    if ((st.ti || 0) + 1 < clsList().filter(typeTab).length) {
      st.ti = (st.ti || 0) + 1; st.triedCars = []; st.car = null; st.noCar = 0; st.tabbed = 0; st.waitUntil = Date.now() + 500;
      return;
    }
    st.ti = 0;
    // Avval bitta vagondan qidiriladi; topilmasa, ruxsat bo‘lsa vagonlarga bo‘linadi
    if (canSplit() && !st.splitNow) {
      st.splitNow = true; st.triedCars = []; st.car = null; st.noCar = 0; st.waitUntil = Date.now() + 500;
      say('Turli vagonlardan yig\u2018ilmoqda...');
      return;
    }
    // Alohida ham: joy yetmasa, bitta kam yo‘lovchi uchun qayta qidiriladi
    if (cfg.part && cfg.n > 1) {
      setK(cfg.n - 1);
      st.splitNow = false; st.kept = []; st.usedSplit = []; st.triedCars = []; st.car = null; st.noCar = 0; st.waitUntil = Date.now() + 500;
      say(cfg.n + ' ta joy qidirilmoqda...');
      return;
    }
    setK(cfg.full);
    st.triedCars = []; st.car = null; st.noCar = 0; st.waitUntil = Date.now() + 2000;
    if (cfg.watch && cfg.auto && st.lastTrain) {
      st.skip[st.lastTrain] = Date.now() + 10000;
      st.lastTrain = '';
      say(text + '. Poyezdlar ro\u2018yxatiga qaytilmoqda');
      // Nega bron bo\u2018lmagani foydalanuvchiga aytiladi (bir sabab 5 daqiqada bir marta)
      if (st.whyText !== text || Date.now() - st.whyAt > 300000) {
        st.whyText = text; st.whyAt = Date.now();
        why(text);
      }
      history.back();
    } else say(text + ', qayta tekshiraman');
  }
  // true: kerakli turdagi vagon ochiq turibdi. Aks holda joy tanlanmaydi.
  function carReady() {
    var now = Date.now(), cur = current();
    var need = wanted();
    if (need && cur.type !== need) {
      st.car = null;
      var tab = typeTab(need);
      if (tab && (st.tabbed || 0) < 4) {
        st.tabbed = (st.tabbed || 0) + 1; st.triedCars = []; st.badSeats = []; st.mine = {}; st.lastSeat = null;
        fire(tab); st.waitUntil = now + 500; say('Vagon turi tanlanmoqda...');
        return false;
      }
      if (!st.noCar) st.noCar = now;
      if (now - st.noCar > 4000) giveUp('\u26A0 Tanlangan turdagi vagon topilmadi');
      return false;
    }
    st.tabbed = 0;
    var cars = carList();
    if (!cars.length) return !cfg.max;
    var open = cars.map(carNo).indexOf(cur.n);
    var low = Math.min.apply(null, cars.filter(function (c, k) { return st.triedCars.indexOf(k) < 0 && hasRoom(c) && carOk(c); }).map(function (c) { return priceOf(c) || 1e12; }));
    if (cur.n !== null && open >= 0 && carOk(cars[open]) && (!apiPlaces(cur.n) || hasRoom(cars[open])) && (st.car === open || (st.car === null && !((priceOf(cars[open]) || 1e12) > low)))) { st.car = open; st.noCar = 0; return true; }
    if (st.car !== null && cars[st.car] && carOk(cars[st.car])) {
      if (cur.n === null || open === st.car) return true;
      fire(cars[st.car]); st.waitUntil = now + 500; st.car = null;
      return false;
    }
    // Mos vagonlar ichidan avval eng arzoni ochiladi
    var order = cars.map(function (c, k) { return k; }).sort(function (a, b) { return (priceOf(cars[a]) || 1e12) - (priceOf(cars[b]) || 1e12); });
    for (var j = 0; j < order.length; j++) {
      var i = order[j];
      if (st.triedCars.indexOf(i) < 0 && hasRoom(cars[i])) {
        st.car = i; st.badSeats = []; st.mine = {}; st.lastSeat = null; st.noCar = 0;
        fire(cars[i]); st.waitUntil = now + 500; say('Mos vagon ochilmoqda...');
        return false;
      }
    }
    if (!st.noCar) st.noCar = now;
    if (now - st.noCar > 4000) giveUp('\u26A0 Mos narxdagi bo\u2018sh vagon topilmadi');
    return false;
  }
  function isPassengerStep() {
    return !!document.querySelector('app-pages-passenger-add, input[placeholder="Familiya"]');
  }

  document.addEventListener('click', function (e) {
    if (!st.learning || panel.contains(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    st.learning = false;
    cfg.tag = e.target.localName;
    var best = null;
    [4, 2, 1].forEach(function (d) {
      if (best && best.c >= 2) return;
      var sg = chain(e.target, d);
      var c = countMatch(cfg.tag, sg, d);
      if (!best || c > best.c) best = { d: d, sg: sg, c: c };
    });
    cfg.sig = best.sg;
    cfg.depth = best.d;
    GM_setValue('tag', cfg.tag);
    GM_setValue('sig2', cfg.sig);
    GM_setValue('depth', cfg.depth);
    resetRun();
    showTip(7000);
    if (best.c >= 2) say('O\u2018rgandim \u2713 Topilgan bo\u2018sh joylar: ' + best.c + ' ta');
    else say('\u26A0 Faqat ' + best.c + ' ta joy topildi. Boshqa bo\u2018sh joyni bosib, qayta o\u2018rgating');
  }, true);

  // Vagon sxemasi: joyni rang yoki sinf nomiga qarab emas, ichidagi raqamiga qarab topadi
  function rnd(list) { return list[Math.floor(Math.random() * list.length)]; }
  function mapSeats() {
    // 1-usul: saytning sxema guruhlari (g.seats > g, id = joy raqami)
    var direct = [].slice.call(document.querySelectorAll('svg g.seats > g')).map(function (g) {
      var n = /^\d{1,3}$/.test(g.id) ? g.id : g.textContent.trim();
      return { id: n, g: g, t: g };
    }).filter(function (x) { return /^\d{1,3}$/.test(x.id) && visible(x.g); });
    if (direct.length) return direct;
    var map = {};
    // 2-usul: sxemadagi raqamli yozuvlar
    [].slice.call(document.querySelectorAll('svg text, svg tspan')).forEach(function (t) {
      var n = t.textContent.trim();
      if (!/^\d{1,3}$/.test(n) || panel.contains(t) || !visible(t)) return;
      var g = t.closest('g');
      if (!g || g.textContent.trim() !== n) return;
      while (g.parentElement && g.parentElement.localName === 'g' && g.parentElement.textContent.trim() === n) g = g.parentElement;
      map[n] = { id: n, g: g, t: t };
    });
    // 3-usul: sxema oddiy HTML elementlardan chizilgan bo‘lsa
    if (!Object.keys(map).length) autoSeats().forEach(function (e) {
      var n = e.textContent.trim();
      map[n] = { id: n, g: e.parentElement.textContent.trim() === n ? e.parentElement : e, t: e };
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  // Joyning ko‘rinishi: bosilgandan keyin o‘zgarsa, tanlangan hisoblanadi
  function look(seat) {
    return [seat.g].concat([].slice.call(seat.g.querySelectorAll('*'))).map(function (e) {
      var c = getComputedStyle(e);
      return (e.getAttribute('class') || '') + '|' + (e.getAttribute('fill') || '') + '|' + c.fill + '|' + c.stroke;
    }).join(';');
  }
  function has(seat, re) {
    return [seat.g].concat([].slice.call(seat.g.querySelectorAll('*'))).some(function (e) {
      return re.test(e.getAttribute('class') || '');
    });
  }
  var BUSY = /disabled|busy|occupied|sold|reserved|unavailable/i;
  // Band joy kulrangroq, bo‘sh joy oppoq: joy shaklining rangiga qaraymiz
  function someColor(seat, test) {
    return [seat.g].concat([].slice.call(seat.g.querySelectorAll('rect,path,polygon,circle,div,span'))).some(function (e) {
      var c = getComputedStyle(e);
      var v = (e.namespaceURI === 'http://www.w3.org/2000/svg' ? (c.fill || e.getAttribute('fill')) : c.backgroundColor) || '';
      var m = v.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i), rgb;
      if (m) rgb = [1, 2, 3].map(function (i) { return parseInt(m[i], 16); });
      else {
        m = v.match(/^rgba?\(([^)]+)\)/);
        if (!m) return false;
        var p = m[1].split(/[ ,\/]+/).map(Number);
        if (p.length > 3 && p[3] === 0) return false;
        rgb = p.slice(0, 3);
      }
      return test(rgb[0], rgb[1], rgb[2]);
    });
  }
  function isGrey(seat) {
    return someColor(seat, function (r, g, b) {
      var lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      return lo >= 190 && hi <= 246 && hi - lo <= 20;
    });
  }
  function isBlue(seat) {
    return someColor(seat, function (r, g, b) { return b >= 120 && b - r >= 40 && b >= g; });
  }
  // Keyingi joyni tanlaydi. Muhimlik tartibi: yonma-yon, pastki/yuqori, chetki emas.
  // Kupe va plaskartda toq raqam pastki, juft raqam yuqori; 4 ta joy bitta bo‘lim.
  function chooseSeat(free, sel, need, last, berth, near) {
    var bad = function (n) { return berth === 'low' ? n % 2 === 0 : berth === 'up' ? n % 2 === 1 : false; };
    var edge = function (n) { return n <= 2 || n >= last - 1; };
    var part = function (n) { return Math.ceil(n / 4); };
    function score(set) {
      var all = sel.concat(set), parts = {};
      all.forEach(function (n) { parts[part(n)] = 1; });
      return [
        near && all.length > 1 ? Object.keys(parts).length : 0,
        set.filter(bad).length,
        near && all.length > 1 ? Math.max.apply(null, all) - Math.min.apply(null, all) : 0,
        set.filter(edge).length
      ];
    }
    function cmp(a, b) { for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
    var best = null, ties = [];
    free.forEach(function (first) {
      var set = [first];
      while (set.length < need) {
        var next = null, ns = null;
        free.forEach(function (n) {
          if (set.indexOf(n) >= 0) return;
          var s = score(set.concat(n));
          if (!ns || cmp(s, ns) < 0) { next = n; ns = s; }
        });
        if (next === null) break;
        set.push(next);
      }
      var s = score(set), d = best ? cmp(s, best) : -1;
      if (d < 0) { best = s; ties = [first]; } else if (d === 0) ties.push(first);
    });
    return rnd(ties);
  }
  function pickSeat(free, sel, all) {
    var last = Math.max.apply(null, all.map(function (x) { return +x.id; }));
    var berth = clsList().every(function (k) { return k === 'kupe' || k === 'plaskart'; }) ? cfg.berth : '';
    if (current().type === 'plaskart') free = free.filter(function (x) { return zoneOk(+x.id, 'plaskart'); });
    if (!free.length) return;
    var id = chooseSeat(free.map(function (x) { return +x.id; }), sel.map(function (x) { return +x.id; }),
      cfg.n - (st.kept || []).length - sel.length, last, berth, cfg.near);
    return free.filter(function (x) { return +x.id === id; })[0];
  }
  // true qaytsa, kerakli joylar tanlangan
  function mapTick() {
    var all = mapSeats();
    if (!all.length) {
      if (!st.empty) st.empty = Date.now();
      if (Date.now() - st.empty > 4000 && carList().length > 1) {
        var list = carList(), at = st.car !== null ? st.car : 0;
        if (st.triedCars.indexOf(at) < 0) st.triedCars.push(at);
        st.car = null; st.empty = 0;
        var next = list.map(function (c, i) { return i; }).filter(function (i) { return st.triedCars.indexOf(i) < 0 && hasRoom(list[i]); })[0];
        if (next === undefined) giveUp('\u26A0 Vagonlarda joy topilmadi');
        else { st.car = next; fire(list[next]); st.waitUntil = Date.now() + 600; }
        return false;
      }
      say('\u26A0 Sxemada joylar topilmadi. \u201CSxema\u201D ko\u2018rinishi ochiqligini tekshiring');
      return false;
    }
    st.empty = 0;
    rememberCar();
    var sel = all.filter(function (x) {
      return has(x, /(^|[\s_-])(selected|active|checked)($|[\s_-])/i) || (st.mine[x.id] && look(x) !== st.mine[x.id]);
    });
    var kept = (st.kept || []).length;
    st.done = kept + sel.length;
    if (st.lastSeat) {
      // Sekin telefonda belgi kech chiqadi: bo‘sh joyni darhol yaroqsiz demaymiz
      var seen = sel.some(function (x) { return x.id === st.lastSeat; });
      if (!seen && Date.now() - (st.seatTry || 0) < 900) return false;
      if (!seen) { st.badSeats.push(st.lastSeat); delete st.mine[st.lastSeat]; }
      st.lastSeat = null;
    }
    if (kept + sel.length >= cfg.n) return true;
    st.goN = 0;
    var free = all.filter(function (x) {
      return !has(x, BUSY) && st.badSeats.indexOf(x.id) < 0 && sel.indexOf(x) < 0;
    });
    // Hamma joy "kulrang" chiqsa, rang belgisi ishonchsiz: bosib tekshirishga o‘tamiz
    // Plaskart, kupe va SV: ko‘k = bo‘sh. Boshqa vagonlar: oppoq = bo‘sh, kulrang oq = band
    var type = current().type || clsList()[0] || '';
    var blueFree = type ? (type === 'kupe' || type === 'plaskart' || type === 'sv') : all.some(isBlue);
    var colored = free.filter(function (x) { return blueFree ? isBlue(x) : !isGrey(x); });
    // Rang bo‘yicha joy yetmasa, qolganlari ham bosib tekshiriladi (band joy tanlanmaydi)
    if (colored.length + sel.length + kept >= cfg.n || (st.splitNow && colored.length)) free = colored;
    else free = all.filter(function (x) { return !has(x, BUSY) && st.badSeats.indexOf(x.id) < 0 && sel.indexOf(x) < 0; });
    // Server ro‘yxati bo‘lsa, faqat undagi bo‘sh joylar tanlanadi (rang tahlili shart emas)
    var places = apiPlaces(current().n);
    if (places) free = all.filter(function (x) { return places.indexOf(+x.id) >= 0 && st.badSeats.indexOf(x.id) < 0 && sel.indexOf(x) < 0; });
    if (free.length && (st.splitNow || free.length + sel.length + kept >= cfg.n)) {
      var p = pickSeat(free, sel, all);
      st.mine[p.id] = look(p);
      st.lastSeat = p.id;
      st.seatTry = Date.now();
      seq(p.t, 0, 0);
      st.waitUntil = Date.now() + 80;
      say(p.id + '-joy tanlanmoqda (' + sel.length + '/' + cfg.n + ')');
      return false;
    }
    // Bu vagonda yetarli joy yo‘q: boshqa vagon. Bo‘linayotganda tanlanganlar qoladi
    if (st.splitNow) {
      if (sel.length) {
        var no = current().n;
        sel.forEach(function (x) { st.kept.push(x.id); (st.usedSplit = st.usedSplit || []).push({ car: no, seat: x.id }); });
      }
    } else sel.forEach(function (x) { seq(x.t, 0, 0); });
    var cars = carList();
    var here = st.car !== null ? st.car : Math.max(0, cars.map(carNo).indexOf(current().n));
    if (st.triedCars.indexOf(here) < 0) st.triedCars.push(here);
    var left = cars.map(function (c, i) { return i; }).filter(function (i) {
      return st.triedCars.indexOf(i) < 0 && hasRoom(cars[i]);
    });
    st.badSeats = []; st.mine = {};
    if (!left.length) {
      giveUp('\u26A0 Mos vagonlarda ' + cfg.n + ' ta bo\u2018sh joy yo\u2018q');
      return false;
    }
    var i = left.sort(function (a, b) { return (priceOf(cars[a]) || 1e12) - (priceOf(cars[b]) || 1e12); })[0];
    st.car = i; st.triedCars.push(i); fire(cars[i]); st.waitUntil = Date.now() + 350;
    say('Boshqa vagon ochilmoqda...');
    return false;
  }

  function seatTick() {
    if (Date.now() < (st.waitUntil || 0)) return;
    var map = !!document.querySelector('svg.train-wagon, .cars__card') || mapSeats().length > 0;
    if (!st.pend && st.done < cfg.n && (map || wagons().length) && !carReady()) return;
    if (map && !mapTick()) return;
    if (st.pend) {
      var p = st.pend;
      if (Date.now() - p.t < 150) return;
      var changed = !p.el.isConnected || rawState(p.el) !== p.before;
      if (changed) {
        st.okM = p.m; st.clicked.push(p.el); st.done++; st.pend = null;
        say('Joy tanlandi \u2713 ' + st.done + ' / ' + cfg.n + ' (usul ' + p.m + ')');
        return;
      }
      if (p.m < 4) {
        p.m++; p.before = rawState(p.el); p.t = Date.now();
        fire(p.el, p.m);
        say('Bosish o\u2018tmadi, usul ' + p.m + ' sinalmoqda...');
        return;
      }
      st.clicked.push(p.el); st.pend = null;
      say('\u2717 Sayt bosishni qabul qilmadi, boshqa joy sinalmoqda');
      return;
    }
    if (st.done >= cfg.n) {
      if (!cfg.go) { st.finished = true; say('\u2705 Joylar tanlandi'); return; }
      if (Date.now() < (st.goAt || 0)) return;
      var b = leafMatch(/davom\s*etish/i, 'button,a,div,span', 40).filter(function (x) {
        var btn = x.closest('button') || x;
        return !btn.disabled && btn.getAttribute('aria-disabled') !== 'true' && !/disabled/i.test(btn.getAttribute('class') || '');
      })[0];
      if (b) {
        fire(b); st.goAt = Date.now() + 250; st.goN = (st.goN || 0) + 1;
        if (st.goN > 20) st.finished = true;
        say('\u2705 Joylar tanlandi, Davom etish bosildi (' + st.goN + ')');
      } else say('Joylar tanlandi, Davom etish faollashishi kutilmoqda...');
      return;
    }
    var f = cfg.sig ? freeSeats() : [];
    if (map) return;
    if (!f.length) f = autoSeats();
    if (f.length) {
      var m0 = st.okM || 0;
      if (!st.done) try { sessionStorage.setItem('urx_seatAt', String(Date.now())); } catch (e) { /* ignore */ }
      st.pend = { el: f[0], m: m0, before: rawState(f[0]), t: Date.now() };
      fire(f[0], m0);
      say('Joy bosildi, tekshirilmoqda... (topilgan bo\u2018sh joy: ' + f.length + ')');
      return;
    }
    var w = wagons().filter(function (x) { return x.j > 0 && !st.tried[x.n] && carOk(x.el); })[0];
    if (w) { st.tried[w.n] = 1; fire(w.el); st.waitUntil = Date.now() + 300; say('Vagon ' + w.n + ' ochilmoqda... (' + st.done + '/' + cfg.n + ')'); }
    else { st.tried = {}; st.clicked = []; say('Bo\u2018sh joy yo\u2018q, qayta tekshiryapman... (' + st.done + '/' + cfg.n + ')'); }
  }

  // Yo‘lovchilar tartibidagi JSHSHIRlar. Bo‘sh o‘rin = shu yo‘lovchiga chegirma so‘ralmaydi.
  function pinList() {
    return (cfg.pins || '').split(/[,;]/).map(function (s) { return s.replace(/\s/g, ''); });
  }
  function talabaLabel(i) {
    var pen = ((cfg.pax || [])[i] || {}).type === 'pen';
    var has = function (e) { return (pen ? /men\s*nafaqadaman/i : /men\s*talabaman/i).test(e.textContent); };
    if (pen) {
      var scope = document.querySelectorAll('app-pages-passenger-add')[i] || document;
      return [].slice.call(scope.querySelectorAll('label,span,div')).filter(function (e) { return e.textContent.length < 90 && has(e); }).pop();
    }
    var block = document.querySelectorAll('app-pages-passenger-add')[i];
    if (block) return [].slice.call(block.querySelectorAll('.student__text')).filter(has)[0];
    return [].slice.call(document.querySelectorAll('.student__text')).filter(has)[i];
  }
  function stopDisc(text) {
    st.finished = true;
    say('\u26A0 ' + text + '. Band qilinmadi, tekshirib o\u2018zingiz davom eting');
    notify(text, 4);
  }
  // true qaytsa, barcha so‘ralgan chegirmalar tasdiqlangan
  function discountTick(total) {
    var pins = pinList(), now = Date.now();
    while (st.dk < total && !pins[st.dk]) { st.dk++; st.ds = 0; }
    if (st.dk >= total) return true;
    var pin = pins[st.dk], who = (st.dk + 1) + '-yo\u2018lovchi';
    if (!/^\d{14}$/.test(pin)) { stopDisc(who + ': JSHSHIR 14 ta raqam bo\u2018lishi kerak'); return false; }
    var label = talabaLabel(st.dk);
    if (!label) {
      if (!st.dt) st.dt = now;
      if (now - st.dt > 2500) {
        notify(who + ': bu poyezdda chegirma belgisi yo\u2018q, to\u2018liq narxda davom etilmoqda', 2);
        st.dk++; st.ds = 0; st.dt = 0;
      }
      return false;
    }
    var box = [].slice.call(document.querySelectorAll('.modal-layer input.modal-input')).filter(visible)[0];
    var chk = (label.closest('label') || label.parentElement).querySelector('input[type=checkbox]');
    var ok = [].slice.call(document.querySelectorAll('button')).filter(function (x) {
      return visible(x) && x.textContent.trim() === 'Davom etish';
    })[0];
    var done = chk ? chk.checked : st.okClicked;
    if (st.ds === 3 && done && box && !ok && (st.okClicked || now - st.dt > 4000)) { box.closest('.modal-layer').dispatchEvent(new MouseEvent('click', { bubbles: true })); return false; }
    if (done && !box && !ok && (st.ds === 0 || st.ds === 3 || now - st.dt > 3000)) { st.okClicked = false; st.dk++; st.ds = 0; st.dt = 0; st.discN = (st.discN || 0) + 1; say(who + ': chegirma qo\u2018llandi \u2713'); return false; }
    if (st.ds === 0) {
      fire(label, 2); st.ds = 1; st.dt = now; say(who + ': chegirma so\u2018ralmoqda...');
    } else if (st.ds === 1 && box) {
      var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      box.focus();
      var typed = '';
      pin.split('').forEach(function (ch) {
        box.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ch }));
        typed += ch;
        setter.call(box, typed);
        box.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
        box.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: ch }));
      });
      box.dispatchEvent(new Event('change', { bubbles: true }));
      st.ds = 2; st.dt = now;
    } else if (st.ds === 2 && now - st.dt > 40) {
      var send = document.querySelector('.modal-layer button.modal-send');
      if (send && !send.disabled) { fire(send, 2); st.ds = 3; st.dt = now; say(who + ': sayt tekshirmoqda...'); }
    } else if (st.ds === 3 && ok) {
      var text = '';
      for (var node = ok.parentElement, k = 0; node && k < 4 && !text; node = node.parentElement, k++) {
        text = node.textContent.replace('Davom etish', '').trim().slice(0, 300);
      }
      if (/xato|topilmadi|mavjud emas|rad etil|\u043e\u0448\u0438\u0431\u043a|\u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d/i.test(text)) {
        stopDisc(who + ': sayt chegirmani rad etdi'); return false;
      }
      if (now - st.dt > 100) { ok.click(); st.okClicked = true; st.dt = now; }
    }
    if (now - st.dt > 30000) stopDisc(who + ': chegirma tasdiqlanmadi (qadam ' + st.ds + ')');
    return false;
  }

  function norm(t) {
    return (t || '').toUpperCase().replace(/['`\u2018\u2019\u02BB\u02BC]/g, '').replace(/\s+/g, ' ').trim();
  }
  // Yozilgan ismning har bir so‘zi variantdagi BUTUN so‘zga teng bo‘lishi kerak (tartibi muhim emas)
  function words(t) { return norm(t).split(/[^A-Z0-9\u0400-\u04FF]+/).filter(Boolean); }
  function nameFits(option, name) {
    var o = words(option), w = words(name);
    return w.length > 0 && w.every(function (x) { return o.indexOf(x) >= 0; });
  }
  function stopRun(text) {
    why(text);
    st.finished = true;
    say('\u26A0 ' + text);
    notify(text, 4);
    showTip(15000);
  }
  function filled(block) {
    var f = block.querySelector('input[formcontrolname="doc"]');
    var g = block.querySelector('input[placeholder="Familiya"]');
    return !!((f && f.value.replace(/\s/g, '').length > 4) || (g && g.value));
  }

  /*FILL*/
  // Ilovada kiritilgan maʼlumot bilan yo‘lovchi formasini to‘g‘ridan-to‘g‘ri to‘ldirish
  function fieldKey(el, block) {
    var box = el, up = el.parentElement, lv = 0;
    while (up && up !== block && lv++ < 4 && up.querySelectorAll('input,select,ng-select').length === 1) { box = up; up = up.parentElement; }
    return norm([el.getAttribute('placeholder'), el.getAttribute('formcontrolname'), el.getAttribute('name'), box.textContent].join(' '));
  }
  function setValue(el, v) {
    var proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    ['input', 'change', 'blur'].forEach(function (n) { el.dispatchEvent(new Event(n, { bubbles: true })); });
  }
  // true: hamma maydon to‘ldirildi; aks holda yetishmayotganlar ro‘yxati
  // Yorliq bo‘yicha ro‘yxatdan tanlash (hujjat turi, davlat)
  function pickList(block, label, value) {
    var tags = [].slice.call(block.querySelectorAll('label,span,div,p,mat-label')).filter(function (e) { var t = norm(e.textContent); return t.length < 60 && label.test(t); });
    var box = tags.pop(), list = 'select,ng-select';
    while (box && box !== block && !box.querySelector(list)) box = box.parentElement;
    var el = box && box.querySelector(list);
    if (!el) return false;
    var same = function (t) { return norm(t) === norm(value); };
    if (el.tagName === 'SELECT') {
      var o = [].slice.call(el.options).filter(function (x) { return same(x.textContent); })[0];
      if (o && el.value !== o.value) setValue(el, o.value);
      return !!o;
    }
    var cur = el.querySelector('.ng-value-label') || el.querySelector('.ng-value');
    if (cur && same(cur.textContent)) return true;
    var opt = [].slice.call(document.querySelectorAll('.ng-dropdown-panel .ng-option')).filter(function (x) { return same(x.textContent); })[0];
    if (opt) { opt.click(); return false; }
    var scroll = document.querySelector('.ng-dropdown-panel-items');
    if (scroll) scroll.scrollTop = scroll.scrollTop + scroll.clientHeight + 40 >= scroll.scrollHeight ? 0 : scroll.scrollTop + 120;
    else (el.querySelector('.ng-select-container') || el).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    return false;
  }
  // 5 yoshgacha bola: tugma bosiladi va yangi ochilgan qism to‘ldiriladi
  function fillKid(block, kid) {
    var fams = [].slice.call(document.querySelectorAll('input[placeholder^="Familiya"]'));
    var all = [].slice.call(document.querySelectorAll('input[placeholder^="Familiya"]')).filter(function (i) { return block.contains(i) || block.__kid === i; });
    var target = block.__kid && block.__kid.isConnected ? block.__kid : all[1];
    if (!target) {
      if (block.__before) target = fams.filter(function (i) { return block.__before.indexOf(i) < 0; })[0];
      if (!target) {
        var add = [].slice.call(block.querySelectorAll('button,a')).filter(function (b) { return /BOLA QOSHING/.test(norm(b.textContent)); })[0];
        if (add && !block.__before) { block.__before = fams; add.click(); }
        return false;
      }
    }
    block.__kid = target;
    var part = target.parentElement;
    while (part && part.querySelectorAll('input').length < 4) part = part.parentElement;
    if (!part || part.querySelectorAll('input[placeholder^="Familiya"]').length !== 1) return false;
    return fillForm(part, kid) === true;
  }
  function fillForm(block, p) {
    var all = [].slice.call(block.querySelectorAll('input,select')).map(function (e) { return { e: e, k: fieldKey(e, block) }; });
    var text = all.filter(function (f) { return !/^(radio|checkbox|hidden)$/.test(f.e.type) && f.e.tagName === 'INPUT' && !f.e.closest('ng-select'); });
    var find = function (re, not) { var f = text.filter(function (x) { return re.test(x.k) && !(not && not.test(x.k)); })[0]; return f && f.e; };
    var d = p.birth.split('-'), dmy = d[2] + '.' + d[1] + '.' + d[0];
    var slash = d[2] + '/' + d[1] + '/' + d[0];
    var last = block.querySelector('input[placeholder^="Familiya"]') || find(/FAMILIYA|SURNAME|LASTNAME/);
    var first = find(/(^| )ISM|FIRSTNAME|(^| )NAME( |$)/, /FAMILIYA|OTA|SHARIF|SURNAME|LASTNAME/);
    var birth = find(/TUGILGAN|BIRTH|(^| )DOB( |$)/);
    var doc = block.querySelector('input[formcontrolname="doc"],input[placeholder^="Seriya va raqam"]');
    var serie = null;
    if (!doc) {
      serie = find(/SERI/, /RAQAM|NUMBER/);
      doc = serie ? find(/RAQAM|NUMBER/, /SERI|TELEFON|PHONE/) : find(/HUJJAT|PASPORT|PASSPORT|SERIYA|DOCUMENT/);
    }
    var missing = [];
    var put = function (el, val, same, label) {
      if (!el) { missing.push(label); return; }
      if (!same(el.value)) setValue(el, val);
      if (!same(el.value) && el.tagName === 'INPUT' && el.type !== 'date') { el.focus(); el.select(); document.execCommand('insertText', false, val); el.dispatchEvent(new Event('blur', { bubbles: true })); }
      if (!same(el.value)) missing.push(label);
    };
    var eq = function (a) { return function (v) { return norm(v) === norm(a); }; };
    put(last, p.last, eq(p.last), 'familiya');
    put(first, p.first, eq(p.first), 'ism');
    // Otasining ismi: xorij yo\u2018nalishlarida sayt shart qiladi
    var mid = p.nomid ? null : find(/OTASI|SHARIF|MIDDLE|PATRONYM|\u041e\u0422\u0427\u0415\u0421\u0422\u0412/);
    if (p.mid) { if (mid) put(mid, p.mid, eq(p.mid), 'otasining ismi'); }
    else if (mid && !mid.value && (mid.required || /ng-invalid/.test(mid.className))) missing.push('otasining ismi');
    if (p.dtype && /HUJJAT TURI/.test(norm(block.textContent)) && !pickList(block, /HUJJAT TURI/, p.dtype)) return ['hujjat turi'];
    if (p.cn && /BERILGAN DAVLAT/.test(norm(block.textContent)) && !pickList(block, /BERILGAN DAVLAT/, p.cn)) return ['davlat'];
    if (p.nomid) {
      var no = [].slice.call(block.querySelectorAll('label')).filter(function (l) { return /SHARIFI YOQ/.test(norm(l.textContent)); })[0];
      var nb = no && (no.querySelector('input') || document.getElementById(no.htmlFor));
      if (nb && !nb.checked) nb.click();
      mid = null;
    }
    put(birth, birth && birth.type === 'date' ? p.birth : birth && (birth.value + birth.placeholder).indexOf('/') >= 0 ? slash : dmy, function (v) { var n = v.replace(/\D/g, ''); return n === d[2] + d[1] + d[0] || n === d[0] + d[1] + d[2]; }, 'tug‘ilgan sana');
    var m = serie && p.doc.match(/^([A-Z-]+)(\d+)$/);
    var num = m ? m[2] : p.doc;
    if (serie) put(serie, m ? m[1] : '', eq(m ? m[1] : ''), 'pasport seriyasi');
    put(doc, num, function (v) { return v.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === num.replace(/[^A-Za-z0-9]/g, ''); }, 'pasport raqami');
    // Jins: matnli tugma/radio, qiymatli radio yoki select belgilanadi
    var sex = p.sex === 'F' ? /^(AYOL|АЁЛ|ЖЕНСКИЙ|ЖЕНЩИНА|ЖЕН|FEMALE)$/ : /^(ERKAK|ЭРКАК|МУЖСКОЙ|МУЖЧИНА|МУЖ|MALE)$/;
    var val = p.sex === 'F' ? /^(F|FEMALE|AYOL|W)$/i : /^(M|MALE|ERKAK)$/i;
    var q = function (s) { return [].slice.call(block.querySelectorAll(s)); };
    // eng ichki mos element (ro‘yxatda oxirgisi) bosiladi
    var opt = q('label,button,a,li,div,span,[role="radio"],mat-radio-button').filter(function (l) { return sex.test(norm(l.textContent)); }).pop();
    var radio = q('input[type="radio"]').filter(function (r) { return val.test(r.value) || val.test(r.id); })[0];
    if (opt) {
      var lab = opt.closest('label,mat-radio-button') || opt;
      var r = lab.querySelector('input') || (lab.htmlFor && document.getElementById(lab.htmlFor)) || radio;
      if (r ? !r.checked : !/(^| )(active|selected|checked)( |$)/.test(opt.className)) opt.click();
      if (r && !r.checked) r.click();
      if (r && !r.checked) missing.push('jins');
    } else if (radio) {
      if (!radio.checked) radio.click();
    } else all.forEach(function (f) {
      if (f.e.tagName !== 'SELECT') return;
      var o = [].slice.call(f.e.options).filter(function (x) { return sex.test(norm(x.textContent)); })[0];
      if (o && f.e.value !== o.value) setValue(f.e, o.value);
    });
    // Viloyat maydoni yo‘q formada uni talab qilmaymiz
    if (p.reg && /BERILGAN VILOYAT/.test(norm(block.textContent)) && !pickRegion(block, p.reg)) missing.push('viloyat');
    if (!missing.length && p.kid && !fillKid(block, p.kid)) missing.push('bola ma’lumoti');
    return missing.length ? missing : true;
  }
  // “Hujjat berilgan viloyat” ro‘yxati: ochiladi, so‘ng mos band bosiladi
  function regKey(t) { var n = norm(t); return n.split(' ')[0] + (/^TOSHKENT/.test(n) && /SHAH| SH( |\.|$)/.test(n) ? '-SH' : ''); }
  function pickRegion(block, reg) {
    var want = regKey(reg), labels = [].slice.call(block.querySelectorAll('label,span,div,p,mat-label')).filter(function (e) { return /BERILGAN VILOYAT/.test(norm(e.textContent)) && norm(e.textContent).length < 90; });
    var box = labels.pop(), list = 'select,ng-select,mat-select,[role="combobox"],.dropdown-toggle';
    while (box && box !== block && !box.querySelector(list)) box = box.parentElement;
    var el = box && box.querySelector(list);
    if (!el) return false;
    if (el.tagName === 'SELECT') {
      var o = [].slice.call(el.options).filter(function (x) { return regKey(x.textContent) === want; })[0];
      if (o && el.value !== o.value) setValue(el, o.value);
      return !!o;
    }
    var shown = el.querySelector('.ng-value-label,.mat-select-value-text,.mat-mdc-select-value-text') || el;
    if (regKey(shown.value || shown.textContent) === want) return true;
    var item = [].slice.call(document.querySelectorAll('.ng-option,mat-option,[role="option"],.dropdown-item,.dropdown-menu li')).filter(function (x) { return visible(x) && regKey(x.textContent) === want; })[0];
    if (item) { item.click(); return false; }
    if (Date.now() - (+el.getAttribute('data-urx') || 0) > 1200) {
      el.setAttribute('data-urx', Date.now());
      var t = el.querySelector('.ng-select-container,.mat-select-trigger,.mat-mdc-select-trigger,input') || el;
      t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); t.click();
    }
    return false;
  }

  /*ENDFILL*/
  // Faqat ilovaning hamrohlar oynasida ishlatiladi
  /*SYNC*/
function syncRun(list) {
  var k = 0, t0 = Date.now(), stable = 0, rows = -1, opened = 0, sent = 0, miss = '';
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var all = function (s, root) { return [].slice.call((root || document).querySelectorAll(s)).filter(visible); };
  var buttons = function (re, root) { return all('button,a', root).filter(function (b) { return !b.disabled && re.test(norm(b.textContent)); }); };
  var next = function (ok, msg) { post({ type: 'sync', doc: list[k].doc, ok: ok, msg: msg }); k++; t0 = Date.now(); opened = 0; sent = 0; miss = ''; };
  var iv = setInterval(function () {
    if (k >= list.length) { clearInterval(iv); post({ type: 'syncdone' }); return; }
    var p = list[k], now = Date.now();
    var fam = all('input[placeholder^="Familiya"]')[0] || all('input[formcontrolname="doc"]')[0] || all('input[placeholder^="Seriya va raqam"]')[0];
    if (location.href.indexOf('/auth') >= 0 || all('form.login__form')[0] || all('a.login-link')[0]) {
      if (now - t0 > 6000) { clearInterval(iv); if (now - (+sessionStorage.getItem('urx_reauth') || 0) > 60000) { sessionStorage.setItem('urx_reauth', now); location.href = PASSENGERS_URL; } else post({ type: 'syncauth' }); }
      return;
    }
    if (now - t0 > 45000) {
      var seen = all('input,button').map(function (e) { return e.getAttribute('placeholder') || e.getAttribute('formcontrolname') || e.textContent.trim(); }).filter(Boolean).slice(0, 14).join(', ');
      return next(false, (sent ? 'Saqlanganini tasdiqlab bo‘lmadi. ' : 'Forma topilmadi yoki to‘lmadi. ') + (miss ? 'To‘lmagan: ' + miss + '. ' : '') + 'Sahifada: ' + seen);
    }
    var adding = location.pathname.indexOf('/cabinet/new-passenger') >= 0;
    // Saqlangandan keyin forma yopilmasa, ro‘yxatdan tekshiramiz (ko‘pi bilan 2 marta)
    if (adding && sent && now - sent > 4000) {
      var key = 'urx_try_' + p.doc, c = +sessionStorage.getItem(key) || 0;
      if (c >= 2) return next(false, 'Sayt yo‘lovchini saqlamadi. Maʼlumotlarni tekshiring.');
      sessionStorage.setItem(key, c + 1); location.href = PASSENGERS_URL; return;
    }
    if (!adding && location.pathname.indexOf('/cabinet/passengers') < 0) { if (now - t0 > 1000) location.href = PASSENGERS_URL; return; }
    var table = all('.added-passengers')[0];
    var found = table && all('tr', table).some(function (r) { return r.textContent.replace(/[\s-]/g, '').toUpperCase().indexOf(p.doc.replace(/-/g, '')) >= 0; });
    // Jadval boshqacha chizilsa ham: saqlagandan keyin forma yopilib, hujjat raqami sahifada ko‘rinsa
    if (found || (!fam && !adding && document.body.textContent.replace(/[\s-]/g, '').toUpperCase().indexOf(p.doc.replace(/-/g, '')) >= 0)) return next(true, '');
    if (sent) return;
    // Jadval bo‘lib-bo‘lib chiziladi: takror qo‘shmaslik uchun barqarorlashishini kutamiz
    var n = table ? all('tr', table).length : 0;
    if (n !== rows) { rows = n; stable = now; }
    if (!adding && !table && now - t0 < 3000) return;
    if (now - stable < 700) return;
    if (!fam) {
      var add = buttons(/QOSHISH|ДОБАВИТЬ/)[0];
      if (add && now - opened > 2000) { opened = now; add.click(); }
      return;
    }
    var box = fam.closest('app-pages-passenger-add, form, .modal-layer, .modal') || document.body;
    var res = fillForm(box, p);
    if (res !== true) { miss = res.join(', '); return; }
    miss = '';
    var save = buttons(/SAQLASH|QOSHISH|TASDIQLASH|СОХРАНИТЬ|ДОБАВИТЬ/, box).pop();
    if (save) { sent = now; save.click(); }
    else miss = 'saqlash tugmasi faol emas; xato maydonlar: ' + (all('[formcontrolname].ng-invalid', box).map(function (e) { return e.getAttribute('formcontrolname'); }).join(', ') || 'aniqlanmadi');
  }, 150);
}
  /*ENDSYNC*/
  // Avval saqlangan yo‘lovchilardan tanlanadi (tez), u yerda bo‘lmasa forma to‘ldiriladi
  function nextPax() { st.pk++; st.how = ''; st.startAt = 0; st.pickedAt = 0; st.fillAt = 0; }
  function ownTick(block, p, now) {
    var who = (st.pk + 1) + '-yo\u2018lovchi';
    if (!st.startAt) st.startAt = now;
    if (st.how !== 'form') {
      var doc = block.querySelector('input[formcontrolname="doc"]');
      var num = p.doc.replace(/^[A-Z-]+/, '');
      if (st.pickedAt) {
        var val = doc ? doc.value.replace(/\s/g, '').toUpperCase() : '';
        if (doc ? val.length > 4 : filled(block)) {
          // Bir xil ismli boshqa odam tanlanib qolmasin: pasport raqami tekshiriladi
          if (val.replace(/\D/g, '').length >= num.length && val.indexOf(num) < 0) st.how = 'form';
          else if (!p.kid || fillKid(block, p.kid)) nextPax();
          else if (now - st.pickedAt > 8000) stopRun(who + ': bola ma\u2019lumoti to\u2018ldirilmadi. Saytda o\u2018zingiz tekshiring');
        } else if (now - st.pickedAt > 1200) st.how = 'form';
        return;
      }
      var select = block.querySelector('ng-select.form__select') || block.querySelector('ng-select');
      if (!select) { st.how = 'form'; return; }
      var opts = [].slice.call(document.querySelectorAll('.ng-dropdown-panel .ng-option')).filter(function (o) { return !/ng-option-disabled/.test(o.className); });
      var found = opts.filter(function (o) { return nameFits(o.textContent, p.last + ' ' + p.first); });
      var exact = found.filter(function (o) { return o.textContent.replace(/\s/g, '').toUpperCase().indexOf(num) >= 0; });
      var pick = exact[0] || (found.length === 1 ? found[0] : null);
      if (pick) { fire(pick, 2); st.pickedAt = now; say(who + ' saqlanganlardan tanlandi'); return; }
      // Ro‘yxat ochilgan, lekin bu odam yo‘q (yoki ro‘yxat bo‘sh): formaga o‘tiladi
      if (now - st.startAt > (opts.length ? 500 : 1000)) { st.how = 'form'; return; }
      if (!opts.length && now - (st.openAt || 0) > 300) { st.openAt = now; fire(select.querySelector('.ng-select-container') || select, 2); }
      return;
    }
    var res = fillForm(block, p);
    if (res === true) {
      // Sayt taklif qilsa, keyingi safar ro‘yxatdan tanlash uchun saqlab qo‘yiladi
      var save = [].slice.call(block.querySelectorAll('label')).filter(function (l) { return /SAQLA|ESLAB QOL|СОХРАНИТЬ/.test(norm(l.textContent)); })[0];
      var box = save && (save.querySelector('input[type=checkbox]') || (save.htmlFor && document.getElementById(save.htmlFor)));
      if (box && !box.checked) box.click();
      nextPax();
      return;
    }
    if (!st.fillAt) st.fillAt = now;
    if (now - st.fillAt > 8000) stopRun(who + ': ' + res.join(', ') + ' to\u2018ldirilmadi. Saytda o\u2018zingiz tekshiring');
    else say(who + ' ma\u2019lumoti kiritilmoqda...');
  }

  function passengerTick() {
    var blocks = [].slice.call(document.querySelectorAll('app-pages-passenger-add'));
    if (!blocks.length) {
      blocks = [].slice.call(document.querySelectorAll('input[placeholder="Familiya"]')).filter(visible)
        .map(function (i) { return i.closest('form') || i.parentElement.parentElement; });
    }
    if (!blocks.length) { say('Yo\u2018lovchi formasi kutilmoqda...'); return; }
    var total = Math.min(blocks.length, cfg.n), now = Date.now();
    var own = cfg.pax && cfg.pax.length;
    // Sayt turli vagondagi joylarni bitta buyurtmaga qo‘shmasa, formalar kam chiqadi
    if ((st.usedSplit || []).length && blocks.length < cfg.n) {
      if (!st.shortAt) st.shortAt = now;
      if (now - st.shortAt > 8000) {
        try { sessionStorage.setItem('urx_nosplit', '1'); } catch (e) { /* ignore */ }
        st.usedSplit = []; resetRun();
        notify('Sayt turli vagondagi joylarni bitta buyurtmaga qo\u2018shmadi. Endi bitta vagondan qidiriladi', 3);
        location.href = sessionStorage.getItem('urx_trainsUrl') || '/uz/home';
        return;
      }
    }
    if (own) {
      if (blocks.length < cfg.n) {
        if (!st.formAt) st.formAt = now;
        if (now - st.formAt > 15000) stopRun('Saytda ' + cfg.n + ' ta o\u2018rniga ' + blocks.length + ' ta yo\u2018lovchi formasi chiqdi. Saytda o\u2018zingiz davom eting');
        else say('Yo\u2018lovchi formalari kutilmoqda...');
        return;
      }
      if (st.pk < total) { ownTick(blocks[st.pk], cfg.pax[st.pk], now); return; }
    }
    while (!own && st.pk < total && filled(blocks[st.pk])) { st.pk++; st.popen = false; st.tries = 0; }

    if (st.pk < total) {
      var block = blocks[st.pk];
      var select = block.querySelector('ng-select');
      if (!select) { say('\u201CSaqlangan yo\u2018lovchilar\u201D ro\u2018yxati topilmadi'); return; }
      var opts = [].slice.call(document.querySelectorAll('.ng-dropdown-panel .ng-option')).filter(function (o) {
        return !/ng-option-disabled/.test(o.className);
      });
      if (!opts.length) {
        if (now - (st.openAt || 0) > 150) {
          st.openAt = now;
          fire(select.querySelector('.ng-select-container') || select, 2);
          say('Ro\u2018yxat ochilmoqda...');
        }
        return;
      }
      if (now - (st.pickAt || 0) < 80) return;
      var name = (cfg.names.split(',')[st.pk] || '').trim();
      if (!name) { stopRun((st.pk + 1) + '-yo\u2018lovchi ismi kiritilmagan. Sozlamalarga yozing'); return; }
      var found = opts.filter(function (o) { return nameFits(o.textContent, name); });
      var list = function (a) { return a.map(function (o) { return o.textContent.trim(); }).join('; '); };
      if (found.length === 1) {
        fire(found[0], 2); st.pickAt = now; st.tries = 0;
        say('Yo\u2018lovchi ' + (st.pk + 1) + ' tanlandi');
      } else if (found.length > 1) {
        stopRun('\u201C' + name + '\u201D bir nechta odamga mos: ' + list(found) + '. To\u2018liqroq yozing');
      } else if (++st.tries > 60) {
        stopRun('\u201C' + name + '\u201D ro\u2018yxatda yo\u2018q. Bor: ' + list(opts));
      }
      return;
    }

    if (st.pk >= total) {
      if (!discountTick(total)) return;
      // Tarif limiti: ilova ruxsat bergan joylar sonidan oshsa avto-bron ishlamaydi
      if (cfg.book && cfg.n <= GM_getValue('allow', 0)) {
        var bb = leafMatch(/joylarni\s*band\s*qilish/i, 'button,a,div,span', 40)[0];
        if (bb && own && (bb.closest('button') || bb).disabled) {
          if (!st.waitAt) st.waitAt = now;
          // Ro\u2018yxatdan tanlangan yo\u2018lovchida maydon bo\u2018sh qolishi mumkin: ilovadagi ma\u2019lumot bilan qayta to\u2018ldiriladi
          var lack = [];
          if (now - st.waitAt > 1000) for (var f = 0; f < total; f++) {
            var r = fillForm(blocks[f], cfg.pax[f]);
            if (r !== true) lack.push((f + 1) + '-yo\u2018lovchi: ' + r.join(', '));
          }
          if (now - st.waitAt > 8000) {
            var bad = [].slice.call(document.querySelectorAll('[formcontrolname].ng-invalid')).filter(visible)
              .map(function (e) { return e.getAttribute('formcontrolname'); });
            stopRun('Sayt formani qabul qilmadi. ' + (lack.length ? 'To\u2018lmagan: ' + lack.join('; ') + '. ' : '') +
              (bad.length ? 'Xato maydonlar: ' + bad.join(', ') : 'Bo\u2018sh maydonlarni tekshiring'));
          }
        }
        else if (bb) {
          var cc = st.car !== null ? carList()[st.car] : null;
          var lastCar = savedCar() || carNo(cc) || current().n, seats = Object.keys(st.mine || {});
          if ((st.usedSplit || []).length) {
            var parts = st.usedSplit.concat(seats.map(function (s) { return { car: lastCar, seat: s }; }));
            seats = parts.map(function (p) { return p.car + '-vagon ' + p.seat; });
            lastCar = parts.map(function (p) { return p.car; }).filter(function (c, i, a) { return a.indexOf(c) === i; }).join(', ');
          }
          st.info = { car: lastCar, seats: seats, names: cfg.names || '' };
          fire(bb); st.finished = true;
          st.booked = true; st.shownAt = 0; st.bookAt = Date.now(); st.personal = false; st.afterN = 0; st.afterAt = 0;
          say('\u2705 Yo\u2018lovchilar qo\u2018shildi, band qilish bosildi');
          notify('Joylar band qilinmoqda', 2);
        }
        else say('Yo\u2018lovchilar qo\u2018shildi, band qilish tugmasi topilmadi');
      } else {
        st.finished = true;
        say('\u2705 Yo\u2018lovchilar qo\u2018shildi. \u201CJoylarni band qilish\u201D ni o\u2018zingiz bosing');
        notify('Joy topildi! O\u2018zingiz band qiling', 5);
      }
      return;
    }
  }

  var NOSEAT = /mest\s*yo.q|joy\s*yo.q|o.rin\s*yo.q|\u043c\u0435\u0441\u0442\s*\u043d\u0435\u0442/i;
  // Poyezd kartasi tanlangan tur, vagon va narxga mosmi
  function fits(txt) {
    if (cfg.kind && !new RegExp(cfg.kind, 'i').test(txt)) return false;
    var re = /(pla(?:s|ts|tz|c)kart\w*|плацкарт[а-я]*|kupe|купе|\bsv\b|lyuks|люкс|o.rindiqli|сидяч[а-я]*|yumshoq\w*|umumiy|мягк[а-я]*|общи[а-я]*|ekonom\w*|econom\w*|эконом[а-я]*|biznes|business|бизнес|\bvip\b)/gi, m, marks = [];
    while ((m = re.exec(txt))) marks.push({ name: m[1], i: m.index });
    var parts = marks.map(function (x, k) {
      return { name: x.name, body: txt.slice(x.i + x.name.length, k + 1 < marks.length ? marks[k + 1].i : txt.length) };
    });
    if (!parts.length) return !cfg.cls && !cfg.max ? { known: false, plain: true } : null;
    var res = { known: true, max: 0, sum: 0 }, any = false;
    parts.forEach(function (q) {
      var names = typesIn(q.name);
      if (!clsMatch(names)) return false;
      var free = q.body.match(/^\s*[:\-]?\s*(\d+)(?!\d|[ \u00a0,.]\d{3}|[ \u00a0]*(so.?m|sum|uzs|\u0441\u0443\u043c))/i);
      if (NOSEAT.test(q.body) || (free && +free[1] === 0)) return false;
      if (cfg.max) {
      var pr = q.body.match(/(\d{1,3}(?:[ \u00a0,.]\d{3})+|\d{4,})\s*(so.?m|sum|uzs|\u0441\u0443\u043c)/i);
      if (!pr || +pr[1].replace(/\D/g, '') > cfg.max) return false;
      }
      any = true;
      if (!free) res.known = false;
      else { res.max = Math.max(res.max, +free[1]); res.sum += +free[1]; }
    });
    return any ? res : null;
  }

  // --- Server javobi (ilova saytning javobidan saqlab qo‘yadi) ---
  var APICAR = { plaskart: /pla(s|ts|tz|c)kart|плацкарт/i, kupe: /kupe|купе/i, sv: /^(sv|св)$|lyuks|люкс/i, 'o.rindiq': /rindiq|сидяч/i, yumshoq: /yumshoq|мягк/i, umumiy: /umumiy|общи/i };
  // Bakavoysiz: plaskartda 36 dan katta (yon) joylar olinmaydi
  function zoneOk(n, type) { return cfg.zone !== 'main' || !APICAR.plaskart.test(type || '') || n <= 36; }
  function trainOk(t) { var w = cfg.train.toUpperCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean); return !w.length || w.some(function (x) { return t.toUpperCase().indexOf(x) >= 0; }); }
  function stored(key) { try { var d = JSON.parse(sessionStorage.getItem(key)); return d && Date.now() - d.t < 60000 ? d : null; } catch (e) { return null; } }
  function plainNo(t) { return String(t).replace(/\s/g, '').toUpperCase(); }
  function berthOk(n) { return cfg.berth === 'low' ? n % 2 === 1 : cfg.berth === 'up' ? n % 2 === 0 : true; }
  // Ro‘yxatdagi poyezdda mos joy soni. null: ma’lumot yo‘q, sahifa matni o‘qiladi
  function apiSeats(train) {
    var d = stored('urx_list');
    if (!d || !train || SEATED.indexOf(cfg.cls) >= 0) return null;
    var t = d.list.filter(function (x) { return plainNo(x.number) === plainNo(train); })[0];
    if (!t) return null;
    var res = { known: true, sum: 0, max: 0 };
    (t.cars || []).forEach(function (c) {
      if (!apiOk(c.type)) return;
      var tf = c.tariffs || [], free = +c.freeSeats || 0, x = c.seatDetail || {};
      if (APICAR['o.rindiq'].test(c.type)) {
        free = tf.filter(function (f) { return !cfg.max || f.tariff <= cfg.max; }).reduce(function (s, f) { return s + (+f.freeSeats || 0); }, 0);
      } else {
        if (cfg.max && tf.length && Math.min.apply(null, tf.map(function (f) { return f.tariff; })) > cfg.max) return;
        if (cfg.berth === 'low') free = (+x.down || 0) + (+x.lateralDn || 0);
        if (cfg.berth === 'up') free = (+x.up || 0) + (+x.lateralUp || 0);
      }
      if (cfg.zone === 'main' && APICAR.plaskart.test(c.type)) free = (cfg.berth === 'up' ? 0 : +x.down || 0) + (cfg.berth === 'low' ? 0 : +x.up || 0);
      res.sum += free; res.max = Math.max(res.max, free);
    });
    return res;
  }
  // Ochilgan poyezdda shu vagonning bo‘sh joy raqamlari. null: ma’lumot yo‘q
  function apiPlaces(carNum) {
    var d = stored('urx_det');
    if (!d || !carNum || SEATED.indexOf(cfg.cls) >= 0) return null;
    // Bir vagon bir nechta tarif/guruhda kelishi mumkin. Oxirgi guruh avvalgi
    // guruhdagi yagona bo‘sh joyni o‘chirib yubormasligi uchun joylarni birlashtiramiz.
    var matched = false, out = [];
    (d.groups || []).forEach(function (g) {
      (g.cars || []).forEach(function (c) {
        if (+c.n !== +carNum) return;
        matched = true;
        var ok = apiOk(g.type) && !(cfg.max && +g.tariff > +cfg.max);
        if (!ok) return;
        var seated = APICAR['o.rindiq'].test(g.type);
        (c.places || []).forEach(function (n) {
          n = +n;
          if (Number.isFinite(n) && (seated || (berthOk(n) && zoneOk(n, g.type))) && out.indexOf(n) < 0) out.push(n);
        });
      });
    });
    return matched ? out : null;
  }

  // Javobi kutilayotgan "Izlash": sahifa qayta yuklansa ham yo‘qolmaydi
  function setChk(t) { st.chk = t; try { sessionStorage.setItem('urx_chk', String(t)); } catch (e) { /* ignore */ } }
  function endChk(ok) { setChk(0); send({ type: 'check', phase: 'end', ok: ok }); }
  function apiFail(since) { try { return +sessionStorage.getItem('urx_apiErr') >= since; } catch (e) { return false; } }

  var ERR = /xatolik yuz berdi|server xatosi|ошибка сервера|bad gateway|service unavailable|gateway time/i;
  function siteError(since) {
    var api = 0;
    try { api = Number(sessionStorage.getItem('urx_apiErr')) || 0; } catch (e) { /* ignore */ }
    return !navigator.onLine || api >= since || ERR.test(document.body.innerText || '');
  }
  // ===== To‘g‘ridan-to‘g‘ri bron: sahifalarni bosmasdan, saytning o‘z so‘rovi bilan =====
  // Namuna (yo‘lovchi va mijoz ma’lumoti) sayt o‘zi yuborgan muvaffaqiyatli brondan olinadi
  var RES = '/api/v3/universal-orders/reserve';
  var CAPTCHA = /captcha|cf-challenge|challenge-platform|turnstile/i;
  window.__urxStop = GM_getValue('stop', '');
  function block(reason) { window.__urxStop = reason; GM_setValue('stop', reason); }
  function observe(url, status, text) {
    if (url.indexOf('/api/') < 0) return;
    if (status === 403 || status === 429) block('sayt ' + status + ' javobini qaytardi');
    else if (/^\s*</.test(text || '') && CAPTCHA.test(text)) block('sayt robot tekshiruvini so\u2018radi');
    if (url.indexOf(RES) >= 0) {
      var j = null;
      try { j = JSON.parse(text); } catch (e) { /* JSON emas */ }
      window.__urxRes = { status: status, body: j };
    }
  }
  (function hookFetch() {
    var f = window.fetch;
    if (!f || f.__urx) return;
    window.fetch = function (input) {
      var url = String((input && input.url) || input);
      return f.apply(this, arguments).then(function (r) {
        if (url.indexOf('/api/') < 0) return r;
        return r.clone().text().then(function (t) { observe(url, r.status, t); return r; },
          function () { observe(url, r.status, ''); return r; });
      });
    };
    window.fetch.__urx = true;
  })();
  (function hook() {
    var X = window.XMLHttpRequest && XMLHttpRequest.prototype;
    if (!X || X.__urxDirect) return;
    X.__urxDirect = true;
    var open = X.open, head = X.setRequestHeader, snd = X.send;
    X.open = function (m, u) { this.__du = String(u); return open.apply(this, arguments); };
    X.setRequestHeader = function (k, v) {
      if (/^authorization$/i.test(k) && /\/api\//.test(this.__du || '')) window.__urxAuth = v;
      return head.apply(this, arguments);
    };
    X.send = function (body) {
      var u = this.__du || '';
      this.addEventListener('load', function () {
        var t = '';
        try { t = typeof this.response === 'object' && this.response ? JSON.stringify(this.response) : this.responseText; } catch (e) { /* ignore */ }
        observe(u, this.status, t);
      });
      try {
        if (/\/api\/v3\/handbook\/trains\/list/.test(u)) sessionStorage.setItem('urx_query', JSON.stringify(JSON.parse(body).directions.forward));
        if (/\/api\/v1\/users\/friend\/list/.test(u)) localStorage.setItem('urx_uid', JSON.parse(body).userId);
        if (u.indexOf(RES) >= 0) {
          var sent = JSON.parse(body);
          this.addEventListener('load', function () {
            try {
              var r = JSON.parse(this.responseText);
              if (r.code !== 200 || r.messageLevel !== 'OK') return;
              localStorage.setItem('urx_tpl', JSON.stringify({ wc: sent.webCustomer }));
            } catch (e) { /* ignore */ }
          });
        }
      } catch (e) { /* ignore */ }
      return snd.apply(this, arguments);
    };
  })();
  function claims() {
    try {
      var p = String(window.__urxAuth).split(' ').pop().split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(p))));
    } catch (e) { return {}; }
  }
  // Mijoz ma’lumoti: oldingi brondan, bo‘lmasa sayt ro‘yxati va tokendan
  function webCustomer() {
    try { var t = JSON.parse(localStorage.getItem('urx_tpl')); if (t && t.wc && t.wc.id === localStorage.getItem('urx_uid')) return t.wc; } catch (e) { /* ignore */ }
    var id = localStorage.getItem('urx_uid'), c = claims();
    var mail = [c.email, c.username, c.preferred_username, c.sub].filter(function (v) { return /@/.test(v || ''); })[0];
    return id && mail ? { id: id, username: mail, ip: location.hostname } : null;
  }
  // Eski versiya saqlagan yo‘lovchi ma’lumotlarini tozalaymiz
  try { var old = JSON.parse(localStorage.getItem('urx_tpl')); if (old && old.tickets) localStorage.setItem('urx_tpl', JSON.stringify({ wc: old.wc })); } catch (e) { /* ignore */ }
  function docKey(v) { return String(v || '').replace(/\s/g, '').toUpperCase(); }
  // stop: ma’lumot yetmaydi, hech qanday bron qilinmaydi. Aks holda oddiy usulga o‘tiladi.
  function fail(text, stop) { var e = new Error(text); e.stop = !!stop; return e; }
  function paxProblem() {
    var no = function (text, stop) { return { text: text, stop: !!stop }; };
    if (!cfg.pax || !cfg.pax.length) return no('ilovadan yo‘lovchi tanlanmagan');
    if (cfg.pax.length < cfg.n) return no(cfg.n + ' ta joy uchun ' + cfg.pax.length + ' ta yo‘lovchi tanlangan', true);
    for (var i = 0; i < cfg.n; i++) {
      var p = cfg.pax[i], who = (i + 1) + '-yo‘lovchi: ', pin = pinList()[i] || '';
      if (!p.doc) return no(who + 'hujjat raqami kiritilmagan', true);
      if (p.kid && !p.kid.doc) return no(who + 'bolaning hujjat raqami kiritilmagan', true);
      if (p.type === 'st' && !/^\d{14}$/.test(pin)) return no(who + 'talaba chegirmasi uchun 14 raqamli JSHSHIR kerak', true);
      if (p.type === 'pen') return no(who + 'nafaqa chegirmasi bilan tez bron namunasi yo‘q');
      if (p.type && p.type !== 'st' && p.type !== 'adult') return no(who + 'bu chegirma turi uchun tez bron namunasi yo‘q');
      if (p.type !== 'st' && pin) return no(who + 'JSHSHIR kiritilgan, lekin chegirma turi talaba emas');
    }
    var q = null;
    try { q = JSON.parse(sessionStorage.getItem('urx_query')); } catch (e) { /* ignore */ }
    if (!q || !q.date || !q.depStationCode || !q.arvStationCode) return no('yo‘nalish va sana aniqlanmadi');
    // O‘zbekiston stansiya kodlari 29 bilan boshlanadi
    if (!/^29/.test(q.depStationCode) || !/^29/.test(q.arvStationCode)) return no('xalqaro yo‘nalish uchun tez bron namunasi yo‘q');
    if (!window.__urxAuth || !webCustomer()) return no('sayt sessiyasi topilmadi, hisobga kiring');
    return null;
  }
  function canPax() { return !paxProblem(); }
  function toTicket(f, who) {
    var d = String(f.birthDay || '').split('.'), sex = String(f.sex || '').trim().toUpperCase();
    // Saytda jins lotin va kirill harflarida uchraydi
    var gender = /^(M|М|E|Э)/.test(sex) ? 'MALE' : /^(F|Ж|J|A|А)/.test(sex) ? 'FEMALE' : null;
    var name = [f.lastname, f.firstname, f.midname].map(function (x) { return String(x || '').trim(); });
    var lack = [];
    if (!name[0]) lack.push('familiya');
    if (!name[1]) lack.push('ism');
    if (d.length !== 3) lack.push('tug‘ilgan sana');
    if (!gender) lack.push('jins');
    if (!f.doc) lack.push('hujjat raqami');
    if (!f.docType) lack.push('hujjat turi');
    if (!f.citizenship) lack.push('fuqarolik');
    if (f.citizenship === 'UZB' && !f.regionId) lack.push('viloyat');
    if (lack.length) throw fail(who + ': saytdagi ro‘yxatda yetishmaydi: ' + lack.join(', '), true);
    return {
      passengerInfo: { fullName: name.join('='), documentId: docKey(f.doc), documentType: f.docType,
        gender: gender, citizenship: f.citizenship, birthday: d[2] + '-' + d[1] + '-' + d[0], regionId: f.regionId,
        discountType: 'REGULAR', referenceDocument: null, prefix: null, tariffCode: null, child: null },
      pricingMode: 'FULL', hasPatronymics: !!name[2]
    };
  }
  function ageOn(birthday, date) {
    var b = birthday.split('-').map(Number), d = date.split('-').map(Number);
    return d[0] - b[0] - (d[1] < b[1] || (d[1] === b[1] && d[2] < b[2]) ? 1 : 0);
  }
  // Har bron oldidan saytdan yangi ro‘yxat olinadi. Joysiz bola kattaning chiptasi ichida yuboriladi
  function serverTickets(date) {
    return api('/api/v1/users/friend/list', { userId: localStorage.getItem('urx_uid') }).then(function (list) {
      if (!Array.isArray(list)) throw fail('saytdagi yo‘lovchilar ro‘yxati olinmadi');
      var find = function (doc, who) {
        var f = list.filter(function (x) { return docKey(x.doc) === docKey(doc); })[0];
        if (!f) throw fail(who + ' saytdagi ro‘yxatda yo‘q', true);
        return toTicket(f, who);
      };
      return cfg.pax.slice(0, cfg.n).map(function (p, i) {
        var who = (i + 1) + '-yo‘lovchi', t = find(p.doc, who), age = ageOn(t.passengerInfo.birthday, date);
        if (age >= 5 && age <= 10) throw fail(who + ': 5–10 yoshli bola chegirmasi uchun tez bron namunasi yo‘q');
        if (p.kid) {
          t.passengerInfo.child = find(p.kid.doc, who + ' bolasi').passengerInfo;
          if (ageOn(t.passengerInfo.child.birthday, date) >= 5) throw fail(who + ': joysiz bola 5 yoshdan kichik bo‘lishi kerak', true);
        }
        if (p.type === 'st') {
          t.passengerInfo.discountType = 'STUDENT';
          t.passengerInfo.referenceDocument = pinList()[i];
          t.pricingMode = 'DISCOUNTED';
        }
        return t;
      });
    });
  }
  // Talaba huquqi saytda bron oldidan tasdiqlanadi
  function checkDiscounts(tickets, route, day) {
    return tickets.reduce(function (chain, t) {
      var x = t.passengerInfo;
      if (x.discountType === 'REGULAR') return chain;
      return chain.then(function () {
        return api('/api/v2/privileged-users/check', { departureStationCode: route.depStationCode, arrivalStationCode: route.arvStationCode,
          pinfl: x.referenceDocument, discountType: x.discountType, provider: 'EXPRESS', vendorType: 'Default', salesChannel: 'ORDER_WEB',
          departureDate: day, docId: x.documentId.toLowerCase(), birthday: x.birthday.split('-').reverse().join('.'),
          gender: x.gender === 'MALE' ? 'Male' : 'Female' }).then(function (r) {
            if (!r || r.error || !r.data || !r.data.message || r.data.message.en !== 'Successfully confirmed!') throw fail('chegirma tasdiqlanmadi');
          });
      });
    }, Promise.resolve());
  }
  // Tanlangan vagon turiga mosligi (ekonom/biznes/vip seats.js qoidasi bilan)
  function groupOk(g, levels) {
    var want = String(cfg.cls || '').split(',').filter(Boolean);
    var seated = APICAR['o.rindiq'].test(g.type);
    return !want.length || want.some(function (k) {
      if (SEATED.indexOf(k) < 0) return !!APICAR[k] && (APICAR[k].test(g.type) || APICAR[k].test(g.typeShow || ''));
      if (!seated) return false;
      if (levels.length > 1) return +g.tariff === levels[k === 'ekonom' ? 0 : k === 'biznes' ? 1 : levels.length - 1];
      return String((g.services || {}).type).indexOf(k === 'ekonom' ? '2' : '1') === 0;
    });
  }
  // Tez bron faqat avto-bron yoqilgan, tarif limiti yetadigan va joylar bo‘linmaydigan holatda
  function canDirect() {
    return cfg.auto && cfg.book && cfg.n === cfg.full && cfg.n <= GM_getValue('allow', 0) && !cfg.split;
  }
  // Saytning o‘z so‘rovi: 5 soniyada javob bo‘lmasa uziladi
  function api(path, body) {
    var token = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || ['', ''])[1]);
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 5000);
    return fetch(path, { method: 'POST', credentials: 'same-origin', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Language': 'uz', 'device-type': 'BROWSER', 'X-XSRF-TOKEN': token, 'Authorization': window.__urxAuth },
      body: JSON.stringify(body) }).then(function (r) {
        if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
        return r.json();
      }).finally(function () { clearTimeout(timer); });
  }
  function pickRange(groups) {
    var list = groups.slice().sort(function (a, b) { return a.tariff - b.tariff; });
    var levels = list.filter(function (g) { return APICAR['o.rindiq'].test(g.type); })
      .map(function (g) { return +g.tariff; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    for (var i = 0; i < list.length; i++) {
      var g = list[i], kind = g.typeShow || g.type, seated = APICAR['o.rindiq'].test(g.type);
      if (!groupOk(g, levels) || (cfg.max && +g.tariff > +cfg.max)) continue;
      for (var j = 0; j < (g.cars || []).length; j++) {
        var c = g.cars[j], free = (c.places || []).map(Number).sort(function (a, b) { return a - b; });
        for (var k = 0; k + cfg.n <= free.length; k++) {
          var set = free.slice(k, k + cfg.n);
          if (set.every(function (n) { return seated || (berthOk(n) && zoneOk(n, kind)); }))
            return { g: g, car: c, seats: set, range: set[0] + '-' + set[set.length - 1] };
        }
      }
    }
    return null;
  }
  function iso(t) { var a = String(t).split(' '), d = a[0].split('.'); return { date: d[2] + '-' + d[1] + '-' + d[0], time: a[1] + ':00' }; }
  // Har qadamdan oldin: bloklangan yoki to‘xtatilgan bo‘lsa, so‘rov yuborilmaydi
  function alive() {
    if (window.__urxStop) throw fail(window.__urxStop);
    if (!cfg.on) throw fail('foydalanuvchi to‘xtatdi', true);
  }
  function directBook(number) {
    var q = JSON.parse(sessionStorage.getItem('urx_query')), pax, wc = webCustomer();
    return serverTickets(q.date).then(function (t) { pax = t; alive(); return api('/api/v1/handbook/trains', { depDate: q.date, depStationCode: q.depStationCode, arvStationCode: q.arvStationCode, trainNumber: number, trainId: null }); }).then(function (j) {
      alive();
      var tr = j.data.train, route = j.data.route, pick = pickRange(tr.carGroup);
      if (!pick) throw fail('mos joy yo‘q');
      var dep = iso(tr.departureDate), arr = iso(tr.arrivalDate), day = String(tr.departureDate).split(' ')[0];
      var student = pax.some(function (t) { return t.passengerInfo.discountType === 'STUDENT'; });
      var offered = !student ? Promise.resolve() : api('/api/v2/discounts/available', { provider: 'EXPRESS', vendorType: 'Default', salesChannel: 'ORDER_WEB',
        departureDate: day, departureStationCode: route.depStationCode, arrivalStationCode: route.arvStationCode, trainNumber: tr.number }).then(function (list) {
        if (!Array.isArray(list) || list.indexOf('STUDENT') < 0) throw fail('bu poyezdda talaba chegirmasi yo‘q');
      });
      return offered.then(function () { alive(); return checkDiscounts(pax, route, day); }).then(function () {
        alive();
        window.__urxRes = null;
        st.reserveSent = true;
        return api(RES, { channel: 'WEB', orderKind: 'RETAIL', paymentMode: 'CARD', groupType: 'INDIVIDUALS', orderType: 'INDIVIDUAL', providerType: 'EXPRESS', documentMode: 'NAMED',
          subItems: [{
            trainInfo: { trainNumber: tr.number, carNumber: pick.car.number, carType: pick.g.type, serviceClass: pick.g.services.type, directionSequence: 1, brand: tr.brand },
            departure: { code: route.depStationCode, name: route.depStationName, date: dep.date, time: dep.time },
            arrival: { code: route.arvStationCode, name: route.arvStationName, date: arr.date, time: arr.time },
            hasInsurance: false, hasCateringOrder: null, hasGreenTicket: false,
            reserveSeatRequirements: { seatsRange: pick.range }, tickets: pax
          }],
          webCustomer: wc
        });
      }).then(function (r) {
        if (!r || r.code !== 200 || r.messageLevel !== 'OK') {
          var err = fail((r && r.message && r.message.uz) || 'rad etildi');
          err.reply = r;
          throw err;
        }
        return { order: r.response, car: pick.car.number, seats: pick.seats };
      });
    });
  }
  // Avtomatika to‘liq o‘chadi
  function halt(text) {
    setOn(false);
    st.finished = true;
    why(text);
    say('\u26A0 ' + text);
    notify(text, 4);
    showTip(15000);
  }
  function tryDirect(train, id, note) {
    var d = stored('urx_list'), q = sessionStorage.getItem('urx_query');
    var t = d && train && d.list.filter(function (x) { return plainNo(x.number) === plainNo(train); })[0];
    if (!t || !q || (st.noDirect || {})[id] > Date.now()) return false;
    if (window.__urxStop) { halt(window.__urxStop + '. To‘xtatildi, saytni o‘zingiz tekshiring'); return true; }
    var skip = function (text) {
      (st.noDirect = st.noDirect || {})[id] = Date.now() + 30000;
      why('tez usul: ' + text);
    };
    var bad = paxProblem();
    if (bad) {
      if (bad.stop) { halt(bad.text); return true; }
      skip(bad.text);
      return false;
    }
    if (!canDirect()) { skip('tez bron uchun ruxsat yo‘q'); return false; }
    var began = Date.now();
    st.directBusy = true;
    st.reserveSent = false;
    window.__urxRes = null;
    say('⚡ To‘g‘ridan-to‘g‘ri bron qilinmoqda...');
    directBook(t.number).then(function (b) {
      st.directBusy = false;
      var secs = ((Date.now() - began) / 1000).toFixed(2);
      send({ type: 'booked', direct: true, secs: secs, n: cfg.n, log: steps() });
      setOn(false);
      notify(note + '. BAND QILINDI (' + secs + ' s): ' + b.car + '-vagon, joy ' + b.seats.join(', ') + ', buyurtma ' + b.order + '. Saytdagi buyurtmalaringizdan 15 daqiqa ichida to‘lang', 20);
    }).catch(function (e) {
      st.directBusy = false;
      var seen = window.__urxRes || {}, body = e.reply || seen.body;
      var status = seen.status || e.status || 0;
      if (status === 403 || status === 429 || /\b(403|429)\b/.test(e.message)) block('sayt ' + (status || e.message.match(/403|429/)[0]) + ' javobini qaytardi');
      if (window.__urxStop) { halt(window.__urxStop + '. To‘xtatildi, saytni o‘zingiz tekshiring'); return; }
      if (body && body.parameters && body.parameters.riskCode === 'RISK_ACTIVE_LIMIT') {
        st.finished = true; why('saytda to‘lanmagan buyurtmalar limiti'); send({ type: 'unpaid' }); setOn(false); return;
      }
      // So‘rov ketgan, aniq rad javobi yo‘q: qayta urinish ikkinchi bron ochishi mumkin
      var refused = (body && typeof body.code === 'number' && body.code !== 200) || (status >= 400 && status < 500);
      if (st.reserveSent && !refused) { halt('bron natijasi noma’lum. Qayta urinilmadi: saytdagi buyurtmalaringizni tekshiring'); return; }
      if (e.stop) { halt(e.message); return; }
      // Boshqa xatolarda odatdagi usul (sahifalarni bosish) davom etadi
      skip(e.message);
    });
    return true;
  }

  function trainsTick() {
    if (st.directBusy) return;
    var now = Date.now();
    // Xato xabari tez yo‘qolib ketishi mumkin: tekshiruv davomida kuzatib boriladi
    if (st.chk && !st.bad && now - (st.errAt || 0) > 300) { st.errAt = now; st.bad = siteError(st.chk); }
    if (now - st.enteredAt < 60) return;
    var btns = leafMatch(/^\s*poyezdni\s*tanlash\s*$/i, 'button,a,div,span', 40);
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], card = b, up = b.parentElement, lv = 0;
      while (up && up !== document.body && lv < 8) {
        var inside = btns.filter(function (x) { return up.contains(x); }).length;
        if (inside !== 1) break;
        card = up; up = up.parentElement; lv++;
      }
      var txt = card.innerText || '';
      if (!trainOk(txt)) continue;
      if (b.disabled || b.getAttribute('disabled') !== null) continue;
      var train = (txt.match(/(?:^|\s)(\d{3}[ ]?[A-ZА-ЯЎ])(?=\s|$)/m) || [])[1] || '';
      var srv = apiSeats(train);
      var found = srv ? (srv.sum > 0 && !(cfg.kind && !new RegExp(cfg.kind, 'i').test(txt)) ? srv : null) : fits(txt);
      if (!found) continue;
      // Vagon turlari ajratilmagan kartada umumiy "joy yo'q" yozuvi hisobga olinadi
      if (found.plain && NOSEAT.test(txt)) continue;
      // Bo‘sh joylar soni: vagonlarga bo‘lish mumkin bo‘lsa yig‘indi, aks holda bitta turdagi eng ko‘pi
      var have = found.known ? (cfg.split ? found.sum : found.max) : null;
      if (have !== null && have < (cfg.part ? 1 : cfg.full)) continue;
      var k = cfg.part && have !== null ? Math.min(cfg.full, have) : cfg.full;
      var note = 'Joy chiqdi! ' + (cfg.route || 'Kuzatuv') + (cfg.date ? ', ' + cfg.date : '') + (train ? ', poyezd ' + train : '') + ': ' +
        (found.known ? found.sum + ' ta bo\u2018sh joy' : 'joylar soni saytda ko\u2018rsatilmagan') + ' (' + cfg.full + ' yo\u2018lovchi' +
        (k < cfg.full ? ', ' + k + ' tasi uchun' : '') + ')';
      var id = txt.replace(/\s+/g, ' ').slice(0, 60);
      if (st.skip[id] > now) continue;
      if (!cfg.auto) {
        // Faqat xabar beradi; ro‘yxat o‘zgarmasligi uchun yangilamaydi
        var why_ = cfg.book ? '\u201CTopilsa o\u2018zi kirsin\u201D o\u2018chiq' : 'Avto-bron o\u2018chiq (tarif limiti tugagan yoki yo\u2018lovchilar soni limitdan ko\u2018p)';
        say(why_ + '. O\u2018zingiz tanlang');
        if (st.chk && siteOk(st.chk)) endChk(true);
        if (st.told !== note) { st.told = note; why(why_); notify(note + '. ' + why_ + '. O\u2018zingiz tanlang', 5); }
        return;
      }
      var idd = txt.replace(/\s+/g, ' ').slice(0, 60);
      setK(k);
      if (tryDirect(train, idd, note)) return;
      // Bosish o\u2018tmasa (sahifa ochilmasa), boshqa usul bilan qayta bosiladi: signal takrorlanmaydi
      var hit = st.hit && st.hit.id === id && now - st.hit.at < 20000 ? st.hit : (st.hit = { id: id, n: 0, at: 0 });
      if (hit.n && now - hit.at < 4000) return;
      if (hit.n >= 3) {
        st.hit = null; st.skip[id] = now + 5000;
        var told = 0;
        try { told = +sessionStorage.getItem('urx_openFail') || 0; } catch (e) { /* ignore */ }
        if (now - told > 300000) {
          try { sessionStorage.setItem('urx_openFail', String(now)); } catch (e) { /* ignore */ }
          notify('Joy bor, lekin \u201CPoyezdni tanlash\u201D tugmasi ochilmadi. Saytda o\u2018zingiz tanlang', 3);
          // Saytdagi ogohlantirish matni sababni aniqlashga yordam beradi
          var al = [].slice.call(document.querySelectorAll('[role=alert],[class*=toast],[class*=alert],.modal-layer')).filter(function (e) { return visible(e) && !panel.contains(e) && e.textContent.trim(); })[0];
          why('poyezd sahifasi ochilmadi' + (al ? ' (saytda: ' + al.textContent.trim().replace(/\s+/g, ' ').slice(0, 100) + ')' : ''));
        }
        continue;
      }
      try { sessionStorage.setItem('urx_train', txt); if (!hit.n) { sessionStorage.removeItem('urx_log'); sessionStorage.setItem('urx_foundAt', String(now)); } } catch (e) { /* ignore */ }
      if (st.chk && siteOk(st.chk)) endChk(true);
      setK(k);
      fire(b, [0, 2, 1][hit.n]);
      hit.at = now;
      st.lastTrain = id;
      st.enteredAt = now;
      say('\uD83C\uDF89 Poyezd topildi, kirilmoqda...');
      if (!hit.n++) notify(note + '. Kirilmoqda', 2);
      return;
    }
    st.told = false;
    // Har bir "Izlash" bir marta sanaladi: sayt javobi yaxshi bo‘lsa "yaxshi", aks holda "xatolik"
    if (st.chk && now - st.chk >= 1000) {
      var age = now - st.chk;
      if (siteOk(st.chk)) endChk(true);
      else if (apiFail(st.chk) || !navigator.onLine || (age > 5000 && (st.bad || siteError(st.chk))) || age > 20000) endChk(false);
    }
    var ref = cfg.ref * 1000;
    // Oldingi so‘rov javobi kelmaguncha qayta bosilmaydi
    if (st.chk) { say('Sayt javobi kutilmoqda...'); return; }
    if (!st.lastRef || (window.__urxSolo ? now - st.lastRef >= ref : (window.__urxGo || 0) > st.lastRef && now - st.lastRef >= ref - 1000) || now - st.lastRef >= ref * 3) {
      var s = leafMatch(/^\s*izlash\s*$/i, 'button,a,div,span', 20)[0];
      send({ type: 'check', phase: 'start' });
      if (s) { st.bad = false; setChk(now); fire(s); } 
      st.lastRef = now;
      try { sessionStorage.setItem('urx_lastRef', String(now)); } catch (e) { /* ignore */ }
      say('Yangilandi: ' + new Date().toLocaleTimeString());
    } else {
      say('Kuzatilmoqda, navbat kutilmoqda...');
    }
  }

  // To‘lov oynasi: avto-bron, qo‘lda bron yoki sahifa qayta yuklangan bo‘lsa ham taniladi.
  // Shaxsiy karta tanlanadi, rozilik belgilanadi va bankning karta sahifasiga o‘tiladi
  function buttons() { return [].slice.call(document.querySelectorAll('button')).filter(function (b) { return !panel.contains(b) && visible(b); }); }
  function checkoutTick(now) {
    if (location.hostname !== 'eticket.uzrailpass.uz') return false;
    var title = leafMatch(/^\s*Buyurtmani rasmiylashtirish\s*$/i, 'h1,h2,h3,div,span', 60)[0];
    var choose = buttons().filter(function (b) { return /^\s*Usulni tanlang\s*$/i.test(b.textContent); })[0];
    if (choose) st.payBtn = choose;
    var personal = leafMatch(/Shaxsiy/i, 'label,div', 90).filter(function (e) {
      var h = e.closest('label') || e.parentElement || e, t = h.textContent || '';
      return /UZCARD|HUMO/i.test(t) && !/Korporativ/i.test(t);
    })[0] || (title && leafMatch(/^\s*Shaxsiy\s*$/i, 'strong,span,div,p,label', 20)[0]);
    var main = st.payBtn && st.payBtn.isConnected && visible(st.payBtn) ? st.payBtn : null;
    if (!title && !choose && !(personal && main)) {
      // Oyna yopildi: keyingi bron uchun holat tozalanadi
      if (st.payOpen) { st.payOpen = false; st.personal = false; st.clickedPay = false; st.payBtn = null; window.__urxGone = false; }
      return false;
    }
    st.payOpen = true;
    var first = now - (+sessionStorage.getItem('urx_payat') || 0) > 720000;
    if (!st.shownAt && first) { st.shownAt = now; send({ type: 'booked', secs: bookSecs(now), n: cfg.n, log: steps() }); }
    if (st.clickedPay || window.__urxGone || now < st.afterAt) return true;
    st.afterAt = now + 60;
    if (!st.personal) {
      if (personal) { fire(personal, 2); st.personal = true; say('Shaxsiy karta tanlandi'); }
      return true;
    }
    var box = [].slice.call(document.querySelectorAll('input[type=checkbox]')).filter(function (c) {
      var h = c.closest('label') || c.parentElement;
      return h && !panel.contains(c) && /qabul qilaman|roziman|oferta/i.test((h.textContent || '') + ((h.parentElement || {}).textContent || ''));
    })[0];
    if (box && !box.checked) { box.click(); say('Oferta belgilandi'); return true; }
    var pay = buttons().filter(function (b) {
      return !b.disabled && (/so.{0,2}m\s+to.{0,2}lash/i.test(b.textContent) || (b === main && !/Usulni tanlang/i.test(b.textContent)));
    })[0];
    if (!pay) return true;
    var got = typesIn(document.body.innerText || '');
    if (st.booked && got.length && !clsMatch(got)) {
      st.booked = false;
      stopRun('Vagon turi mos emas (' + got.join(', ') + '). To\u2018lov bosilmadi, tekshiring');
      return true;
    }
    var sums = (document.body.innerText || '').match(/\d[\d \u00a0,.]*\s*so.{0,2}m/gi) || [];
    st.price = (pay.textContent.match(/(\d[\d\s,.]*)so.{0,2}m/i) || (sums[sums.length - 1] || '').match(/(\d[\d\s,.]*)so/i) || [])[1];
    st.clickedPay = true; window.__urxGone = true; st.booked = false; st.pay = true;
    say('\uD83D\uDCB3 To\u2018lov sahifasiga o\u2018tilmoqda');
    // Avval ilovaga xabar (chek), keyin bosiladi: sahifa almashsa ham xabar yo‘qolmaydi
    if (first) { try { sessionStorage.setItem('urx_payat', String(now)); } catch (e) { /* ignore */ } payAlert(); }
    fire(pay, 2);
    return true;
  }

  function afterTick() {
    var now = Date.now();
    // Sayt to‘lanmagan bron sababli rad etsa: signalsiz to‘xtab, keyinroq davom etiladi
    if (/(to.lanmagan|неоплач\S*)[^.\n]{0,60}(buyurtma|bron|chipta|заказ|брон)/i.test(document.body.innerText || '')) {
      st.booked = false; st.finished = true; why('saytda to\u2018lanmagan buyurtma bor'); send({ type: 'unpaid' }); return;
    }
    var txt = document.body.innerText || '';
    if (/\b(payme|uzcard|humo|visa|mastercard)\b/i.test(txt)) {
      st.booked = false; st.pay = true;
      say('\uD83D\uDCB3 To\u2018lov bosqichi. To\u2018lovni o\u2018zingiz qilasiz');
      payAlert();
      return;
    }
    if (now < st.afterAt) { say('Keyingi sahifa kutilmoqda...'); return; }
    if (st.afterN >= 6) { st.booked = false; say('To\u2018xtadim. Davomini o\u2018zingiz bajaring'); return; }
    var b = leafMatch(/^\s*(davom\s*etish|tasdiqlash|to.lovga\s*o.tish)\s*$/i, 'button,a', 40).filter(function (x) {
      return !x.disabled && x.getAttribute('disabled') === null;
    })[0];
    if (b) {
      fire(b, 2); st.afterN++; st.afterAt = now + 300;
      say('Keyingi bosqichga o\u2018tilmoqda... (' + st.afterN + ')');
    } else {
      say('Keyingi tugma kutilmoqda...');
    }
  }

  try { var saved = +sessionStorage.getItem('urx_chk') || 0; st.chk = cfg.on && Date.now() - saved < 30000 ? saved : 0; } catch (e) { /* ignore */ }
  if (!cfg.on) { say('To\u2018xtatilgan: davom etish uchun \u25B6 ni bosing'); showTip(15000); }
  var uiKey = '';
  function updateUI() {
    var now = Date.now();
    var onCars = location.href.indexOf('cars-page') >= 0;
    var stage = 1, txt = '--', p = 0, led = '#35e08f', icn = '';
    if (st.booked || st.pay) { stage = 4; led = '#ff5fa8'; icn = 'card'; p = 100; }
    else if (onCars && st.step === 'pass') {
      stage = 3; led = '#6aa8ff';
      txt = Math.min(st.pk, cfg.n) + '/' + cfg.n; p = 100 * Math.min(st.pk, cfg.n) / cfg.n;
    } else if (onCars) {
      stage = 2; led = '#ffc247';
      txt = st.done + '/' + cfg.n; p = 100 * st.done / cfg.n;
    } else if (cfg.watch && st.lastRef) {
      var ref = cfg.ref * 1000, el = now - st.lastRef;
      txt = String(Math.max(0, Math.ceil((ref - el) / 1000)));
      p = Math.min(100, 100 * el / ref);
    }
    if (!cfg.on) led = '#8a90a8';
    var key = [stage, txt, Math.round(p), led, icn, cfg.on].join('|');
    if (key === uiKey) return;
    uiKey = key;
    $('ur_led').style.background = led;
    $('ur_ring').style.setProperty('--p', p + '%');
    put($('ur_rt'), icn ? ic(icn, 15) : txt);
    var h = '';
    for (var i = 1; i <= 4; i++) {
      var c = 's' + (i < stage ? ' done' : (i === stage ? ' on' : ''));
      h += '<div class="' + c + '">' + (i < stage ? ic('check', 11, 3.4) : i) + '</div>';
      if (i < 4) h += '<div class="l' + (i < stage ? ' done' : '') + '"></div>';
    }
    put($('ur_steps'), h);
    put($('ur_pp'), ic(cfg.on ? 'pause' : 'play', 17));
  }

  function tick() {
    var onCars = location.href.indexOf('cars-page') >= 0;
    var onTrains = location.href.indexOf('trains-page') >= 0;
    var onPage = onCars;
    if (panel.style.display !== 'none') panel.style.display = 'none';
    if (!panel.isConnected) document.documentElement.appendChild(panel);
    if (!document.body) return;
    if (onTrains && st.pay) st.pay = false;
    window.__urxBusy = !!(st.booked || st.pay);
    updateUI();
    if (location.href !== st.lastHref) { st.lastHref = location.href; resetRun(); }
    if (checkoutTick(Date.now())) return;
    if (onCars) st.hit = null;
    if (cfg.on && (onCars || onTrains || st.booked)) keepAwake();
    if (st.booked && cfg.on) { afterTick(); return; }
    if (onTrains && cfg.on && cfg.watch && !st.learning) { trainsTick(); return; }
    if (!onPage || !cfg.on || st.learning) return;

    // Bitta joy tanlangach forma shu sahifada chiqsa ham, qolgan joylar tanlanadi
    var more = st.done < cfg.n && mapSeats().length > 0 && document.querySelectorAll('app-pages-passenger-add').length < cfg.n;
    var step = isPassengerStep() && !more ? 'pass' : 'seat';
    if (step !== st.step) {
      st.step = step; st.finished = false; st.pk = 0; st.popen = false; st.tries = 0; resetDisc(); st.goN = 0; st.goAt = 0; st.waitAt = 0; st.fillAt = 0;
    }
    if (st.finished) return;
    if (step === 'pass') passengerTick(); else seatTick();
  }
  var lastTick = 0, watchOn = null, watchAt = 0, progKey = '', progAt = 0;
  // Qadam 60 soniya siljimasa, poyezdlar ro‘yxatiga qaytib kuzatuvni davom ettiradi
  function unstick(now) {
    var href = location.href;
    if (href.indexOf('trains-page') >= 0) { try { sessionStorage.setItem('urx_trainsUrl', href); } catch (e) { /* ignore */ } }
    var key = [href, st.booked, st.done, st.pk, st.afterN].join('|');
    var waiting = cfg.on && !st.pay && !st.learning && !window.__logging &&
      (st.booked || (href.indexOf('cars-page') >= 0 && st.goN > 0));
    if (!waiting || key !== progKey) { progKey = key; progAt = now; return; }
    // "Davom etish" 20 martadan keyin ham o‘tmasa (joy olib qo‘yilgan), 60 emas, 8 soniyada qaytiladi
    if (now - progAt < (st.goN > 20 && st.step === 'seat' ? 8000 : 60000)) return;
    why('qadam ' + Math.round((now - progAt) / 1000) + ' soniya siljimadi (' + (msg.textContent || st.step) + ')');
    progAt = now; st.booked = false; st.finished = false; st.step = ''; st.goN = 0; st.goAt = 0; resetRun();
    notify('Qadam to\u2018xtab qoldi, kuzatuv qayta boshlandi. Buyurtmalarni ham tekshiring', 2);
    location.href = sessionStorage.getItem('urx_trainsUrl') || '/uz/home';
  }
  // Bron jarayonida sayt xato ko‘rsatsa, ilova ekranni suratga oladi
  var errSeen = '', errAt = 0;
  function watchErrors(now) {
    if (!cfg.on || now - errAt < 500 || location.href.indexOf('/pay') >= 0) return;
    errAt = now;
    if (!st.booked && location.href.indexOf('cars-page') < 0 && !st.hit) return;
    var box = [].slice.call(document.querySelectorAll('[role=alert],[class*=toast],[class*=alert],.modal-layer')).filter(function (e) {
      return visible(e) && !panel.contains(e) && /xato|xatolik|bo.lmadi|mumkin emas|rad etil|band qilingan|ошибка|не удалось|error/i.test(e.textContent);
    })[0];
    var text = box ? box.textContent.trim().replace(/\s+/g, ' ').replace(/\d{5,}/g, '***').slice(0, 150) : '';
    if (text && text !== errSeen) send({ type: 'shot', text: 'Saytda xato: ' + text });
    errSeen = text;
  }
  // Poyezd topilgandan 60 soniyada to‘lov oynasi chiqmasa, qayerda turgani yoziladi
  var slowAt = 0;
  function watchSlow(now) {
    var from = 0;
    try { from = +sessionStorage.getItem('urx_foundAt') || 0; } catch (e) { /* ignore */ }
    if (!from || st.pay || st.shownAt || from === slowAt || now - from < 60000 || now - from > 180000) return;
    slowAt = from;
    var a = steps();
    why('60 soniyada yakunlanmadi. To\u2018xtagan qadam: ' + (a.length ? a[a.length - 1] : 'noma\u2019lum'));
  }
  function robotShown() {
    return [].slice.call(document.querySelectorAll('iframe[src*="recaptcha/api2/bframe"],iframe[src*="hcaptcha.com"],iframe[src*="challenges.cloudflare.com"],.cf-turnstile,#challenge-form')).some(function (e) {
      return visible(e) && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().top > -1000;
    });
  }
  function guard() {
    if (!cfg.on) return false;
    if (!window.__urxStop && document.body && robotShown()) block('sahifada robot tekshiruvi chiqdi');
    if (!window.__urxStop) return false;
    halt(window.__urxStop + '. To‘xtatildi, saytni o‘zingiz tekshiring');
    return true;
  }
  function run() {
    var now = Date.now();
    if (now - lastTick < 30) return;
    lastTick = now;
    if (guard()) { send({ type: 'watch', on: false }); watchOn = false; return; }
    watchSlow(now);
    watchErrors(now);
    unstick(now);
    var need = !!(cfg.on && (st.booked || (cfg.watch && location.href.indexOf('trains-page') >= 0) ||
      (!st.finished && location.href.indexOf('cars-page') >= 0)));
    if (need !== watchOn || (need && now - watchAt > 10000)) {
      watchOn = need; watchAt = now;
      send({ type: 'watch', on: need });
    }
    tick();
  }
  try { chrome.runtime.onMessage.addListener(function (m) { if (m.type === 'tick') run(); }); } catch (e) { /* ignore */ }
  if (window.__urxTest) window.__urxTest({ cfg: cfg, st: st, tryDirect: tryDirect, paxProblem: paxProblem, run: run, redact: redact });
  // Birinchi qadam biroz keyin: avval ilova sayt so‘rovlarini kuzatishni o‘rnatib oladi
  setInterval(run, 50);
  // Sahifa o‘zgarishi bilan darhol ishlaydi: taymer navbati kutilmaydi
  (function watchDom() {
    if (!document.body) { setTimeout(watchDom, 50); return; }
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled', 'aria-disabled'] });
  })();
})();
