import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, Vibration, Alert, PermissionsAndroid, BackHandler, StatusBar, Linking, AppState, TextInput, Image, ScrollView, StyleSheet, Modal } from 'react-native';
import * as NavBar from 'expo-navigation-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useKeepAwake } from 'expo-keep-awake';
import * as IntentLauncher from 'expo-intent-launcher';
import BackgroundService from 'react-native-background-actions';
import * as Notifications from 'expo-notifications';
import { findSeats, newSeats, seatText, explain } from './seats';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import * as Application from 'expo-application';
import code from './code';
import ui from './uihtml';
import VER from './ver';
import bus from './bus';
import { captureRef } from 'react-native-view-shot';

// GitHub Releases'dagi oxirgi versiyani tekshiradi. Yangisi bo‘lsa raqamini qaytaradi
const RELEASE = `https://github.com/${VER.repo}/releases/latest/download/`;
async function findUpdate() {
  const r = await fetch(RELEASE + 'version.json?t=' + Date.now());
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const v = await r.json();
  return v.build > VER.build ? v.build : 0;
}

function UpdateScreen({ build, skin, onClose }) {
  const [pct, setPct] = useState(null);
  const install = async () => {
    try {
      setPct(0);
      const job = FS.createDownloadResumable(RELEASE + 'ChiptaBron.apk', FS.cacheDirectory + 'update-' + build + '.apk', {},
        p => p.totalBytesExpectedToWrite > 0 && setPct(Math.round(100 * p.totalBytesWritten / p.totalBytesExpectedToWrite)));
      const res = await job.downloadAsync();
      if (res.status !== 200) throw new Error('HTTP ' + res.status);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: await FS.getContentUriAsync(res.uri), flags: 1, type: 'application/vnd.android.package-archive' });
    } catch (e) { Alert.alert('Yangilanmadi', String(e.message || e)); }
    setPct(null);
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={U.bg}>
        <View style={[U.card, { backgroundColor: skin.card }]}>
          <View style={[U.top, { backgroundColor: skin.accent }]}>
            <Text style={U.icon}>🚀</Text>
            <Text style={U.title}>YANGILANISH!!!</Text>
            <Text style={U.ver}>Yangi versiya (build {build})</Text>
          </View>
          <View style={U.body}>
            <Text style={[U.text, { color: skin.night ? '#F3F5FF' : '#141B3C' }]}>Ilovaning yangi versiyasini o‘rnating</Text>
            {pct !== null && <View style={U.bar}><View style={[U.fill, { width: pct + '%', backgroundColor: skin.accent2 }]} /></View>}
            <Pressable disabled={pct !== null} onPress={install} style={[U.btn, { backgroundColor: skin.accent2 }]}>
              <Text style={U.btnText}>{pct === null ? 'O‘rnatish' : 'Yuklanmoqda ' + pct + '%'}</Text>
            </Pressable>
            <Pressable onPress={onClose} style={U.later}><Text style={{ color: '#8A93B8', fontWeight: '700' }}>Keyinroq</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
const U = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#000000B0', justifyContent: 'center', padding: 24 },
  card: { borderRadius: 30, overflow: 'hidden' },
  top: { alignItems: 'center', paddingVertical: 28, borderBottomWidth: 5, borderBottomColor: '#FFC531' },
  icon: { fontSize: 56 },
  title: { color: '#FFC531', fontSize: 30, fontWeight: '900', marginTop: 8 },
  ver: { color: '#FFFFFFCC', marginTop: 4 },
  body: { padding: 22 },
  text: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 18 },
  bar: { height: 10, borderRadius: 5, backgroundColor: '#8A93B833', overflow: 'hidden', marginBottom: 14 },
  fill: { height: 10 },
  btn: { borderRadius: 18, paddingVertical: 16, alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  later: { alignItems: 'center', paddingTop: 14 },
});

// Server manzilini yozing. Bot tokeni faqat serverda turadi.
const SERVER = 'https://chiptabron.fifaakksavdo.workers.dev';
const VIBRATE = [0, 250, 150, 250];
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
// Android kanal ovozi keyin o‘zgarmaydi, shuning uchun har tur uchun alohida kanal
[['yumshoq', 'Qisqa xabarlar', 'yumshoq.wav'], ['musiqali', 'Joy topildi va band qilindi', 'musiqali.wav'], ['ovozsiz', 'Ovozsiz xabarlar', null]].forEach(([id, name, sound]) =>
  Notifications.setNotificationChannelAsync(id, { name, sound, importance: Notifications.AndroidImportance.HIGH, vibrationPattern: VIBRATE, lightColor: '#1668E8' }).catch(() => {}));
const heading = t => t.startsWith('Joy band') ? '🎉 Joy band qilindi!' : /daqiqa qoldi|vaqti tugadi/.test(t) ? '⏰ To‘lov vaqti' : /kirib bo‘lmadi|bajarilmadi/.test(t) ? '⚠️ Diqqat' : t.includes('PDF') ? '🎫 Chiptangiz tayyor' : '🚆 ChiptaBron';
const channel = (body, mute) => mute ? 'ovozsiz' : /^(Joy band qilindi|Joy topildi|Poyezdda joy chiqdi|Mos poyezd chiqdi)|^Joy band!/.test(body) ? 'musiqali' : 'yumshoq';
const content = body => ({ title: heading(body), body, color: '#1668E8' });
let muted = false;
const notify = body => Notifications.scheduleNotificationAsync({ content: content(body), trigger: { channelId: channel(body, muted) } }).catch(() => {});
// Telegram orqali kirgan foydalanuvchi: admin bog‘lanishi uchun xabarlarga qo‘shiladi
const tgContact = () => SecureStore.getItemAsync('tguser').catch(() => null);
const report = async m => fetch(SERVER + '/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...m, tg: await tgContact() }) }).catch(() => {});
const SITE = 'https://eticket.uzrailpass.uz/uz/home';
// Xato skrinshotida shaxsiy ma’lumotlar xiralashtiriladi
const MASK = `(function(){var s=document.createElement('style');s.id='urx_mask';s.textContent='input,select,textarea,ng-select,app-pages-passenger-add,.added-passengers,.ng-dropdown-panel,[class*=user],[class*=profile]{filter:blur(9px)!important}';document.documentElement.appendChild(s)})();true;`;
const UNMASK = `(function(){var s=document.getElementById('urx_mask');if(s)s.remove()})();true;`;
// Sayt WebView'ni bloklamasligi uchun oddiy Chrome sifatida ko‘rinadi
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

// Saytning cookie oynasidagi "Qabul qilaman" tugmasi o‘zi bosiladi (saytning barcha oynalarida)
const COOKIE = `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz' || window.__urxCookie) return;
window.__urxCookie = true;
var yes = /^(qabul qilaman|қабул қиламан|принимаю|принять|согласен|i accept|accept|accept all)$/i;
setInterval(function(){
  Array.prototype.forEach.call(document.querySelectorAll('button, a, [role=button]'), function(b){
    if (!yes.test(b.textContent.trim())) return;
    // Faqat cookie haqidagi oyna ichidagi tugma bosiladi
    for (var p = b.parentElement, i = 0; p && p !== document.body && i < 5; p = p.parentElement, i++)
      if (/cookie|куки/i.test(p.textContent)) {
        // Tugma ko‘ringanidan 4 soniya o‘tgach bosiladi
        if (!b.__urxSeen) b.__urxSeen = Date.now();
        else if (Date.now() - b.__urxSeen >= 4000) { b.__urxSeen = 0; b.click(); }
        return;
      }
  });
}, 500);
})();
`;

// Extension'dagi chrome.* funksiyalarining ilovadagi o‘rnini bosuvchi qism
const INJECT = COOKIE + `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz' || window.__urx) return;
window.__urx = true;
sessionStorage.setItem('urx_open', '1');
var m = document.querySelector('meta[name=viewport]') || document.head.appendChild(document.createElement('meta'));
m.name = 'viewport'; m.content = 'width=1100';
var chrome = {
  storage: { local: {
    get: function(k, cb){ var o = {}; [].concat(k).forEach(function(n){ var v = sessionStorage.getItem('urxs_' + n); if (v !== null) o[n] = JSON.parse(v) }); if (cb) cb(o) },
    set: function(o){ Object.keys(o).forEach(function(n){ sessionStorage.setItem('urxs_' + n, JSON.stringify(o[n])) }) }
  } },
  runtime: {
    sendMessage: function(x){ window.ReactNativeWebView.postMessage(JSON.stringify(x)) },
    onMessage: { addListener: function(f){ window.__tick = f; setInterval(function(){ f({ type: 'tick' }) }, 250) } }
  }
};
try { new Function('chrome', ${JSON.stringify(code)})(chrome); } catch (e) {}
// Akkaunt holati va kuzatuv xabarini ilovaga yuborish
// Saytdan yuklangan PDF chiptani ushlab olish
var grab = function(b){ var f = new FileReader(); f.onload = function(){ var d = String(f.result).split(',')[1] || ''; if (d.indexOf('JVBER') === 0) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pdf', data: d })) }; f.readAsDataURL(b) };
var mk = URL.createObjectURL;
URL.createObjectURL = function(b){ if (b instanceof Blob) grab(b); return mk.call(URL, b) };
document.addEventListener('click', function(e){ var a = e.target.closest && e.target.closest('a[href]'); if (a && a.href.toLowerCase().indexOf('.pdf') > 0) fetch(a.href, { credentials: 'include' }).then(function(r){ return r.blob() }).then(grab) }, true);
var urxIn = function(){
  var all = Object.values(localStorage).concat(Object.values(sessionStorage), document.cookie).join(' ');
  var out = Array.prototype.some.call(document.querySelectorAll('a,button,li,span'), function(e){ return /^\\s*(chiqish|выйти|выход|log ?out)\\s*$/i.test(e.textContent) });
  var live = (all.match(/eyJ[\\w-]+\\.eyJ[\\w-]+\\./g) || []).some(function(t){ try { var x = JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp; return !x || x * 1000 > Date.now() } catch (e) { return true } });
  var guest = document.querySelector('a.login-link, form.login__form') || location.pathname.indexOf('/auth') >= 0;
  var bearer = !guest && Date.now() - (+sessionStorage.getItem('urx_bearer') || 0) < 600000;
  return out || live || bearer || (!guest && !!document.querySelector('a[href*="/cabinet"]'));
};
// Javobsiz qolgan so‘rov: sahifa yangilanadi. 401: eskirgan sessiya tozalanib, qayta kiriladi
var pend = [];
var once = function(k){ if (Date.now() - (+sessionStorage.getItem(k) || 0) < 60000) return false; sessionStorage.setItem(k, Date.now()); return true };
var pathOf = function(u){ try { return new URL(u, location.href).pathname.toLowerCase() } catch (e) { return '' } };
var track = function(method, url){ var path = pathOf(url), r = { t: Date.now(), keep: String(method || 'GET').toUpperCase() !== 'GET' && /pay|order|book|reserv|card|auth|login|passenger/.test(path), path: path }; pend.push(r); return r };
// Sayt javobi tekshiriladi: poyezdlar ro‘yxati kelgan bo‘lsa "yaxshi", xato kodi yoki error bo‘lsa "xatolik"
var verdict = function(path, status, body){
  var dirs = body && body.data && body.data.directions;
  var list = dirs && dirs.forward && dirs.forward.trains;
  var named = /trains/.test(path);
  // Server javobi content.js uchun saqlanadi: bron ham shu ma’lumotga tayanadi
  try {
    var tr = body && body.data && body.data.train;
    if (status === 200 && Array.isArray(list)) sessionStorage.setItem('urx_list', JSON.stringify({ t: Date.now(), list: list }));
    if (status === 200 && tr && Array.isArray(tr.carGroup)) sessionStorage.setItem('urx_det', JSON.stringify({ t: Date.now(), groups: tr.carGroup.map(function(g){ return { type: g.typeShow || g.type, tariff: g.tariff, cars: (g.cars || []).map(function(c){ return { n: parseInt(c.number, 10), places: (c.places || []).map(Number) } }) } }) }));
  } catch (e) {}
  if (status >= 200 && status < 300 && !(body && body.error) && Array.isArray(list)) {
    sessionStorage.setItem('urx_apiOk', Date.now());
    // Ro‘yxat kelishi bilan ilovaga yuboriladi: joy xabari sahifa chizilishini kutmaydi
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'trains', list: list }));
  }
  else if ((named && (status === 0 || (status >= 400 && status !== 401))) || (body && body.error && (named || dirs))) sessionStorage.setItem('urx_apiErr', Date.now());
};
var jsonOf = function(x){ try { return x.responseType === 'json' ? x.response : JSON.parse(x.responseText) } catch (e) { return null } };
var finish = function(r, status){
  var i = pend.indexOf(r); if (i >= 0) pend.splice(i, 1);
  if (status !== 401 || /auth|login/.test(r.path)) return;
  // Token muddati tugaganda bir nechta so‘rov birdan 401 oladi, sayt esa tokenni o‘zi yangilaydi.
  // Shuning uchun token o‘chirilmaydi: 15 soniyada ham tiklanmasa, sessiya tugagan deb ilovaga aytiladi
  var hits = JSON.parse(sessionStorage.getItem('urx_401') || '[]').filter(function(t){ return Date.now() - t < 30000 }).concat(Date.now());
  sessionStorage.setItem('urx_401', JSON.stringify(hits));
  if (hits.length < 3 || window.__urx401) return;
  window.__urx401 = true;
  setTimeout(function(){
    window.__urx401 = false;
    if (!sessionStorage.getItem('urx_401')) return;
    sessionStorage.removeItem('urx_401');
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'needlogin' }));
  }, 15000);
};
// Sayt robot tekshiruvini ketma-ket 3 marta talab qilsa, so‘rovlar to‘xtatiladi
var risky = 0;
var risk = function(x){
  if (x.status >= 200 && x.status < 300 && /trains/.test(pathOf(x.__u))) risky = 0;
  if (x.status !== 403) return;
  var t = ''; try { t = x.responseText || '' } catch (e) {}
  if (t.indexOf('RISK_FLOW') >= 0 && ++risky === 3) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'needlogin', why: 'risk' }));
};
var urxName = function(o){
  if (!o || typeof o !== 'object') return;
  var d = o.data && typeof o.data === 'object' ? o.data : o;
  var n = d.fullName || d.full_name || [d.lastName || d.lastname || d.last_name || d.family_name, d.firstName || d.firstname || d.first_name || d.given_name].filter(Boolean).join(' ') || d.name;
  if (typeof n === 'string' && n.trim() && n.indexOf('@') < 0 && !/[0-9]{5}/.test(n)) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'siteuser', name: n.trim().slice(0, 60) }));
};
var urxToken = function(t){ try { var p = t.split('.')[1].split('-').join('+').split('_').join('/'); urxName(JSON.parse(decodeURIComponent(escape(atob(p))))) } catch (e) {} };
var XP = XMLHttpRequest.prototype, xopen = XP.open, xsend = XP.send, xhead = XP.setRequestHeader;
XP.setRequestHeader = function(k, v){
  var x = this;
  if (String(k).toLowerCase() === 'authorization' && /^bearer .{10,}/i.test(v)) x.addEventListener('loadend', function(){
    if (x.status >= 200 && x.status < 300) { sessionStorage.setItem('urx_bearer', Date.now()); sessionStorage.removeItem('urx_401'); urxToken(String(v).slice(7)) } else if (x.status === 401) { sessionStorage.removeItem('urx_bearer'); window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'dead', t: String(v).slice(7) })) } });
  return xhead.apply(this, arguments) };
XP.open = function(m, u){ this.__m = m; this.__u = String(u); return xopen.apply(this, arguments) };
XP.send = function(){ var x = this, r = track(x.__m, x.__u), aborted = false; x.addEventListener('abort', function(){ aborted = true }); x.addEventListener('loadend', function(){ finish(r, x.status); if (x.status === 200 && /(profile|userinfo|user-info|users?[/]me|account[/](me|info))/i.test(r.path || '')) urxName(jsonOf(x)); if (!aborted) verdict(r.path, x.status, jsonOf(x)); risk(x) }); return xsend.apply(this, arguments) };
var ofetch = window.fetch;
window.fetch = function(a, o){
  var r = track((o && o.method) || (a && a.method), (a && a.url) || String(a));
  return ofetch.apply(this, arguments).then(function(res){
    finish(r, res.status);
    try { res.clone().json().then(function(j){ verdict(r.path, res.status, j) }, function(){ verdict(r.path, res.status, null) }) } catch (e) {}
    return res;
  }, function(err){ finish(r, 0); if (!err || err.name !== 'AbortError') verdict(r.path, 0, null); throw err });
};
setInterval(function(){
  if (window.__logging || /pay/i.test(location.pathname) || document.querySelector('input[autocomplete^=cc-]')) return;
  var stuck = pend.some(function(r){ return !r.keep && Date.now() - r.t > 300000 });
  if (stuck && once('urx_stuck')) location.reload();
}, 2000);
window.__urxLogin = function(u, p){
  if (window.__logging) return; window.__logging = true;
  var n = 0, sent = false;
  var vis = function(e){ return e.offsetWidth > 0 && !e.closest('#urx') };
  var set = function(el, v){ el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); ['input','change','blur'].forEach(function(t){ el.dispatchEvent(new Event(t, { bubbles: true })) }) };
  var type = function(el, v){ el.focus(); el.select(); try { document.execCommand('insertText', false, v) } catch (e) {} el.dispatchEvent(new Event('blur', { bubbles: true })) };
  var q = function(s, root){ return Array.from((root || document).querySelectorAll(s)).filter(vis) };
  var done = function(r){ clearInterval(iv); window.__logging = false; window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'auth', result: r })) };
  var mail = u.indexOf('@') > 0, digits = u.replace(/\\D/g, '').slice(-9), typed = 0, wait = 0, again = false, seen = false, hold = 0;
  var iv = setInterval(function(){
    var pw = q('input[formcontrolname=password], input[type=password]')[0];
    var form = pw && (pw.closest('form') || document.body);
    if (!sent && !pw && n > 3 && urxIn()) return done('ok');
    if (++n > 45) return done(sent ? 'fail' : urxIn() ? 'ok' : 'noform');
    if (sent) {
      if (!pw && (urxIn() || location.pathname.indexOf('/auth') < 0)) return done('ok');
      // Robot tekshiruvi o‘tmadi degan yozuv chiqsa, u yo‘qolgach "Kirish" faqat yana bir marta bosiladi
      if (!again) {
        var robot = /robot emasligingiz|не робот|робот[\\s\\S]{0,60}не подтвержд|не подтвержд[\\s\\S]{0,60}робот/i.test(document.body.innerText || '');
        if (robot && !seen) { seen = true; n = 5 }
        else if (!robot && seen) { again = true; sent = false; hold = 1; n = 0 }
      }
      return;
    }
    if (hold > 0) { hold--; return }
    if (!pw) { var a = q('a.login-link')[0]; if (a && n % 6 === 1) a.click(); return }
    var user = q('input', form).filter(function(e){ if (e === pw || /^(password|checkbox|radio|hidden)$/.test(e.type)) return false; var k = (e.getAttribute('formcontrolname') || '') + ' ' + e.type + ' ' + e.placeholder; return mail ? /mail|pochta|login/i.test(k) : /phone|tel|998/i.test(k) })[0];
    if (!user) { var tab = q('button, a, li, div, span').filter(function(e){ return e.textContent.trim().toUpperCase() === (mail ? 'POCHTA' : 'TELEFON') }).pop(); if (tab) tab.click(); return }
    var fits = mail ? user.value === u : user.value.replace(/\\D/g, '').slice(-9) === digits;
    if (!fits || pw.value !== p) {
      if (++typed > 1) { if (!fits) type(user, mail ? u : digits); if (pw.value !== p) type(pw, p) }
      else { set(user, mail ? u : digits); set(pw, p) }
      return;
    }
    var s = q('button, input[type=submit]').filter(function(e){ return /^\\s*(kirish|войти)\\s*$/i.test(e.textContent || e.value) })[0];
    if (!s || s.disabled) { if (++wait > 6) { wait = 0; type(user, mail ? u : digits); type(pw, p) } return }
    s.click(); sent = true; n = 5;
  }, 700);
};
var search = function(q){
  if (window.__searching) return; window.__searching = true;
  var step = 0, n = 0, t = 0;
  var all = function(s){ return Array.from(document.querySelectorAll(s)).filter(function(e){ return e.offsetWidth > 0 && !e.closest('#urx') }) };
  var low = function(s){ return String(s || '').toLowerCase().replace(/['ʻʼ‘’]/g, '').trim() };
  var set = function(el, v){ el.focus(); el.click(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); ['input','change'].forEach(function(x){ el.dispatchEvent(new Event(x, { bubbles: true })) }) };
  var field = function(words, i){ var a = all('input'); return a.filter(function(e){ var k = low(e.placeholder + ' ' + e.getAttribute('formcontrolname') + ' ' + ((e.closest('label,.form-group,mat-form-field') || {}).textContent || '')); return words.some(function(w){ return k.indexOf(w) >= 0 }) })[0] || a[i] };
  var station = function(name){ var a = all('.station-list__item'), x = a.filter(function(e){ return low(e.textContent) === name })[0]; return x || a.filter(function(e){ return low(e.textContent).indexOf(name) === 0 }).sort(function(p, r){ return p.textContent.length - r.textContent.length })[0] };
  var option = function(v){ var a = all('.ng-option,[role=option],mat-option,li').filter(function(e){ return low(e.textContent).indexOf(low(v)) === 0 }); a.sort(function(x, y){ return x.textContent.length - y.textContent.length }); return a[0] };
  var d = q.date.split('-'), M = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'];
  var end = function(ok){ clearInterval(iv); window.__searching = false; sessionStorage.removeItem('urx_search'); window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'search', ok: ok })) };
  // Ro‘yxatda ko‘rinmagan bekat: saytning qidiruv maydoniga 3 ta harf yoziladi
  var typed = -1;
  var iv = setInterval(function(){
    if (window.__logging || location.href.indexOf('/auth/') >= 0) { step = 0; n = 0; return }
    if (location.href.indexOf('trains-page') >= 0) return end(true);
    if (++n > 300) return end(false);
    var st = all('button.search-field--station'), val = function(el){ return low(((el || {}).querySelector ? el.querySelector('.search-field__value') : {textContent:''}).textContent) };
    if (step === 2 && all('.station-list__item').length && n - t < 12) return;
    if (step === 0 || step === 2) { var k = step / 2; if (st[k]) { if (val(st[k]).indexOf(low(k ? q.to : q.from)) === 0) step += 2; else { st[k].click(); step++; t = n } } }
    else if (step === 1 || step === 3) {
      var name = low(step === 1 ? q.from : q.to);
      var o = n - t >= 1 && (typed === step || n - t > 3 ? station(name) : all('.station-list__item').filter(function(e){ return low(e.textContent) === name })[0]);
      if (o) { o.click(); step++; t = n }
      else if (typed !== step && n - t > 4) { var box = all('input').filter(function(e){ return e.type !== 'hidden' && e.type !== 'date' }).pop(); if (box) set(box, (step === 1 ? q.from : q.to).slice(0, 3)); typed = step }
      else if (n - t > 35) { step--; typed = -1 }
    }
    else if (step === 4) { var db = all('button.search-field--date')[0]; if (db) { db.click(); step = 5; t = n } }
    else if (step === 5) {
      var cal = all('ngb-datepicker')[0];
      if (!cal) { if (n - t > 25) { step = 4 } return }
      var label = ', ' + (+d[2]) + '-' + M[+d[1] - 1] + ', ' + d[0];
      var day = Array.from(cal.querySelectorAll('.ngb-dp-day')).filter(function(e){ return low(e.getAttribute('aria-label')).slice(-label.length) === label && !e.classList.contains('hidden') })[0];
      if (day) { if (day.classList.contains('disabled')) return end(false); (day.firstElementChild || day).click(); step = 6; t = n }
      else { var nx = cal.querySelector('button[aria-label="Next month"]'); if (!nx || nx.disabled) return end(false); nx.click() }
    }
    else if (step === 6 && n - t > 1) {
      var ok = val(st[0]).indexOf(low(q.from)) === 0 && val(st[1]).indexOf(low(q.to)) === 0 && val(all('button.search-field--date')[0]);
      var b = all('button.search-submit')[0];
      if (!b) return;
      if (!ok) { step = 0; return }
      b.click(); step = 7;
    }
  }, 150);
};
// Sayt qayta kirishni so‘rasa, ilovaga xabar beradi
setInterval(function(){
  if (window.__logging) return;
  var f = document.querySelector('form.login__form');
  if ((f && f.offsetWidth > 0) || location.href.indexOf('/auth/') >= 0) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'needlogin' }));
}, 3000);
// Google ilova ichidagi oynadan (WebView) kirishga ruxsat bermaydi: tugma o‘rniga izoh
setInterval(function(){
  var g = document.querySelector('iframe[src*="accounts.google.com/gsi/button"]');
  var box = g && g.parentElement;
  if (!box || box.style.display === 'none') return;
  box.style.display = 'none';
  var note = document.createElement('div');
  note.textContent = 'Google orqali kirish ilovada ishlamaydi. Telefon yoki pochta orqali kiring.';
  note.style.cssText = 'font-size:14px;text-align:center;margin:8px 0';
  box.parentNode.insertBefore(note, box);
}, 1000);
// Telegram vidjeti natijani oynalararo xabar bilan yuborsa
window.addEventListener('message', function(e){
  if (e.origin !== 'https://oauth.telegram.org') return;
  try {
    var d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    var u = d.event === 'auth_user' ? d.auth_data : d.event === 'auth_result' ? d.result : null;
    if (u && u.id) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'tguser', user: u }));
  } catch (err) {}
});
setInterval(function(){
  var f = document.querySelector('iframe[src*="oauth.telegram.org/embed/"]');
  if (!f) return;
  var bot = (f.src.split('/embed/')[1] || '').split('?')[0];
  if (bot && !window.__tgBot) { window.__tgBot = bot; window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'tgbot', name: bot })) }
  var raw = sessionStorage.getItem('urx_tg');
  if (!raw) return;
  var x = JSON.parse(raw);
  if (Date.now() - x.t > 120000 || x.n >= 3 || urxIn()) return sessionStorage.removeItem('urx_tg');
  x.n++; sessionStorage.setItem('urx_tg', JSON.stringify(x));
  window.dispatchEvent(new MessageEvent('message', { origin: 'https://oauth.telegram.org', source: f.contentWindow, data: JSON.stringify({ event: 'auth_user', auth_data: x.u }) }));
}, 2500);
var pending = sessionStorage.getItem('urx_search');
if (pending) search(JSON.parse(pending));
// Kuzatuv yoqilgan, lekin poyezdlar ro‘yxatida emas: yo‘nalish qayta kiritiladi
var idle = 0;
setInterval(function(){
  var path = location.pathname.toLowerCase(), q = sessionStorage.getItem('urx_q');
  if (!q || q === 'null' || sessionStorage.getItem('urx_on') !== 'true' || sessionStorage.getItem('urx_paying') === '1' || window.__searching || window.__logging || window.__urxBusy || /trains-page|cars-page|auth|cabinet|pay|order/.test(path)) { idle = 0; return }
  if (++idle < 3) return;
  idle = 0; sessionStorage.setItem('urx_search', q);
  if (path.indexOf('home') >= 0) search(JSON.parse(q)); else location.href = '/uz/home';
}, 2000);
var prev = '', again = 0, sessN = 0;
setInterval(function(){
  var el = document.getElementById('ur_msg');
  var ok = urxIn();
  var s = JSON.stringify({ type: 'state', login: ok, text: el ? el.textContent : '' });
  if (s !== prev || ++again % 7 === 0) { prev = s; window.ReactNativeWebView.postMessage(s) }
  // Sayt kalitni sessionStorage'da saqlaydi, u ilova yopilganda o‘chadi: ilovaga nusxasi beriladi
  var tk = sessionStorage.getItem('token');
  if (tk && tk.indexOf('eyJ') === 0 && ++sessN % 7 === 1) {
    var d = {}; ['token','user','userId','username','loginService'].forEach(function(k){ var v = sessionStorage.getItem(k); if (v !== null) d[k] = v });
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'sess', d: d }));
  }
}, 2000);
})(); true;`;

// Bekat qidirish: avval sayt API’si (nom + kod), ishlamasa yashirin oynada saytning o‘z ro‘yxatidan
const findScript = q => COOKIE + `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz') return;
var q = ${JSON.stringify(q)};
if (window.__apiQ === q) return;
clearInterval(window.__find);
var seq = window.__findSeq = (window.__findSeq || 0) + 1, n = 0, t = 0, opened = false, vi = 0, before = '', last = '';
var vars = [q, q.replace(/['ʻʼ‘’]/g, "'"), q.replace(/['ʻʼ‘’]/g, '‘'), q.replace(/['ʻʼ‘’]/g, '’'), q.replace(/['ʻʼ‘’]/g, '')].filter(function(x, i, a){ return a.indexOf(x) === i });
var names = function(){ return all('.station-list__item').map(function(e){ return e.textContent.trim() }) };
var all = function(s){ return Array.from(document.querySelectorAll(s)).filter(function(e){ return e.offsetWidth > 0 && !e.closest('#urx') }) };
var done = function(ok, list){ clearInterval(window.__find); window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'stations', q: q, ok: ok, list: list || [] })) };
var dom = function(){ window.__find = setInterval(function(){
  if (++n > 70) return done(t > 0, []);
  var box = all('input').filter(function(e){ return e.type !== 'hidden' && e.type !== 'date' }).pop();
  if (!box) { var st = all('button.search-field--station')[0]; if (st && !opened) { st.click(); opened = true } else if (n % 8 === 0) opened = false; return }
  if (!t) { before = names().join('|'); last = ''; box.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, vars[vi]); ['input','change','keyup'].forEach(function(x){ box.dispatchEvent(new Event(x, { bubbles: true })) }); t = n; return }
  if (n - t < 3) return;
  var key = function(s){ return s.toLowerCase().replace(/['ʻʼ‘’]/g, '') };
  var list = names(), now = list.join('|');
  // Sayt ro‘yxati o‘zgarmagan bo‘lsa, faqat nomi mos kelganlari olinadi
  if (now === before) list = list.filter(function(x){ return key(x).indexOf(key(q)) >= 0 });
  // Ro‘yxat ikki marta bir xil chiqquncha kutiladi
  if (now !== last && n - t < 12) { last = now; return }
  if (list.length && (now !== before || n - t > 7)) return done(true, list.slice(0, 50));
  if (n - t > 10) { if (++vi < vars.length) t = 0; else done(true, []) }
}, 400) };
// Sayt 403/429 qaytarsa, 10 daqiqa API’ga so‘rov yuborilmaydi
if (q.length < 3 || Date.now() < (window.__apiOff || 0)) return dom();
window.__apiQ = q;
var ctl = new AbortController(), timer = setTimeout(function(){ ctl.abort() }, 6000);
var token = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || ['', ''])[1]);
fetch('/api/v1/handbook/stations/list', { method: 'POST', signal: ctl.signal, credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Accept-Language': 'uz', 'device-type': 'BROWSER', 'X-XSRF-TOKEN': token },
  body: JSON.stringify({ name: q }) })
.then(function(r){ if (r.status === 403 || r.status === 429) window.__apiOff = Date.now() + 600000; if (!r.ok) throw 0; return r.json() })
.then(function(j){
  var a = j && !j.error && j.data && j.data.stations;
  if (!Array.isArray(a)) throw 0;
  a = a.filter(function(x){ return x && typeof x.name === 'string' && x.name && typeof x.code === 'string' });
  if (!a.length) throw 0;
  clearTimeout(timer); window.__apiQ = null;
  if (seq !== window.__findSeq) return;
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'stations', q: q, ok: true, list: a.map(function(x){ return x.name.trim() }), codes: a.map(function(x){ return x.code }) }));
})
.catch(function(){ clearTimeout(timer); window.__apiQ = null; if (seq === window.__findSeq) dom() });
})(); true;`;

// Yo‘lovchilarni saytning "Mening sayohatdagi hamrohlarim" bo‘limiga qo‘shadigan skript.
// Formani to‘ldirish funksiyalari content.js dan olinadi.
const PASSENGERS = 'https://eticket.uzrailpass.uz/uz/cabinet/passengers';
const FILL = code.slice(code.indexOf('/*FILL*/'), code.indexOf('/*ENDFILL*/'));
const SYNC = code.slice(code.indexOf('/*SYNC*/'), code.indexOf('/*ENDSYNC*/'));
// Foydalanuvchi "Uzish" yoki "Qo‘lda kirish"ni bosganda sayt ma’lumoti to‘liq tozalanadi (cookie'larni wipe oynasi o‘chiradi)
const CLEAR = `localStorage.clear();
Object.keys(sessionStorage).forEach(function(k){ if (k.indexOf('urx') !== 0 || /^urx_(bearer|401|tg)$/.test(k)) sessionStorage.removeItem(k) });
if (window.indexedDB && indexedDB.databases) indexedDB.databases().then(function(l){ l.forEach(function(d){ indexedDB.deleteDatabase(d.name) }) }).catch(function(){});`;
// Foydalanuvchi o‘zi kiradi; kirish amalga oshgani kuzatiladi
const MANUAL = COOKIE + `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz' || window.__manual) return;
window.__manual = true;
// Sayt telefon ekraniga moslab ko‘rsatiladi
var vp = document.querySelector('meta[name=viewport]') || document.head.appendChild(document.createElement('meta'));
vp.name = 'viewport'; vp.content = 'width=device-width, initial-scale=1';
${INJECT.slice(INJECT.indexOf('var urxIn ='), INJECT.indexOf('// Javobsiz qolgan'))}
var post = function(o){ window.ReactNativeWebView.postMessage(JSON.stringify(o)) };
var grabCred = function(){
  var pw = document.querySelector('input[type=password], input[formcontrolname=password]');
  if (!pw || !pw.value) return;
  var user = Array.from((pw.closest('form') || document.body).querySelectorAll('input')).filter(function(e){ return e !== pw && e.offsetWidth > 0 && ['text','tel','email'].indexOf(e.type) >= 0 })[0];
  if (user && user.value) post({ type: 'typed', u: user.value, p: pw.value });
};
document.addEventListener('input', grabCred, true);
document.addEventListener('click', grabCred, true);
setInterval(grabCred, 700);
window.__check = function(force){
  var pw = document.querySelector('input[type=password]');
  if (urxIn() && !(pw && pw.offsetWidth > 0) && location.pathname.indexOf('/auth') < 0) {
    var copy = function(s){ var o = {}; Object.keys(s).forEach(function(k){ if (k.indexOf('urx') !== 0) o[k] = s.getItem(k) }); return o };
    clearInterval(iv); post({ type: 'done', session: copy(sessionStorage), local: copy(localStorage) });
  } else if (force) post({ type: 'notyet' });
};
var iv = setInterval(window.__check, 1000);
})(); true;`;
const syncScript = list => COOKIE + `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz' || window.__sync) return;
window.__sync = true;
var vp = document.querySelector('meta[name=viewport]'); if (vp) vp.content = 'width=1100';
var PASSENGERS_URL = ${JSON.stringify(PASSENGERS)};
function visible(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
function norm(t) { return (t || '').toUpperCase().replace(/['\`\\u2018\\u2019\\u02BB\\u02BC]/g, '').replace(/\\s+/g, ' ').trim(); }
${FILL}
${SYNC}
syncRun(${JSON.stringify(list)});
})(); true;`;

// To‘lov: karta ma’lumoti saqlanmaydi va serverga yuborilmaydi, faqat bank sahifasiga kiritiladi
const num = s => Number(String(s || '').replace(/\s/g, '').replace(/[.,]\d{2}(?!\d)/, '').replace(/\D/g, ''));
const payScript = d => `(function(d){
var post = function(s){ window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'paystep', step: s })) };
var vis = function(e){ return e.offsetWidth > 0 && !e.closest('#urx') };
var all = function(s){ return Array.from(document.querySelectorAll(s)).filter(vis) };
var set = function(el, v){ el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); ['input','keyup','change','blur'].forEach(function(n){ el.dispatchEvent(new Event(n, { bubbles: true })) }) };
var button = function(re){ return all('button,input[type=submit]').filter(function(b){ return !b.disabled && re.test((b.textContent || b.value || '').trim()) })[0] };
var text = document.body.innerText || '';
if (location.protocol !== 'https:') return;
if (location.hostname === 'eticket.uzrailpass.uz') {
  if (window.__urxPaid || d.sent) return post('back');
  var main = window.__urxBtn || (window.__urxBtn = button(/^Usulni tanlang$/i) || all('button').filter(function(b){ return /^Usulni tanlang$/i.test(b.textContent.trim()) })[0]);
  var radio = all('div,label').filter(function(e){ var t = e.innerText || ''; return /Shaxsiy/.test(t) && /UZCARD|HUMO/i.test(t) && !/Korporativ/.test(t) }).pop();
  if (!radio) return;
  if (!window.__urxPicked) { window.__urxPicked = true; (radio.closest('label') || radio.parentElement || radio).click(); radio.click(); return }
  var box = all('input[type=checkbox]').pop() || document.querySelector('input[type=checkbox]');
  if (box && !box.checked) { box.click(); return }
  if (main && !main.disabled && !/Usulni tanlang/i.test(main.textContent) && !window.__urxGone) { window.__urxGone = true; main.click() }
  return;
}
if (!/(^|[.])hamkorbank[.]uz$/.test(location.hostname)) return;
var inputs = all('input').filter(function(e){ return /^(text|tel|number|password)$/.test(e.type) && !e.disabled });
var hint = function(e){ return [e.placeholder, e.name, e.id, e.autocomplete, e.getAttribute('aria-label')].join(' ') };
var isExp = function(e){ return /exp|muddat|срок|cc-|mm|yy|month|year|(^| )(oy|yil|oo|аа|мм|гг)/i.test(hint(e).replace(/cc-number/i, '')) };
var isCode = function(e){ return /sms|смс|otp|one-time|code|kod|код/i.test(hint(e)) };
var card = inputs.filter(function(e){ return /cc-number/i.test(e.autocomplete) || (/karta|карт|card|pan(number)?( |$)/i.test(hint(e)) && !isExp(e) && !isCode(e)) })[0];
var payRe = /to.{0,2}lov|to.{0,2}lash|оплат|pay|davom|tasdiq|yubor|подтверд|продолж/i;
var agree = function(){ var c = Array.from(document.querySelectorAll('input[type=checkbox]')).filter(function(e){ return !e.checked })[0]; if (c) c.click() };
if (!d.sent) {
  if (!card || window.__urxPaid) return;
  var m = text.match(/([0-9][0-9 \\u00a0]*)(?:[.,][0-9]{2})?\\s*(?:so.{0,2}m|сум|uzs)/i);
  if (m) { var sum = Number(m[1].replace(/[^0-9]/g, '')); if (sum !== d.price) return post('price:' + sum) }
  else { window.__urxNoSum = window.__urxNoSum || Date.now(); if (Date.now() - window.__urxNoSum > 3000) post('site'); return }
  var digits = function(e){ return e.value.replace(/[^0-9]/g, '') };
  if (digits(card) !== d.card) { set(card, d.card); return }
  var exp = inputs.filter(function(e){ return e !== card && !isCode(e) });
  var named = exp.filter(isExp);
  if (named.length) exp = named;
  if (exp.length === 1) { if (digits(exp[0]) !== d.mm + d.yy) { set(exp[0], d.mm + '/' + d.yy); return } }
  else if (exp.length === 2) { if (digits(exp[0]) !== d.mm) { set(exp[0], d.mm); return } if (digits(exp[1]) !== d.yy) { set(exp[1], d.yy); return } }
  else return;
  var pay = button(payRe);
  if (!pay) return agree();
  window.__urxPaid = true; post('sent'); pay.click();
  return;
}
var codes = inputs.filter(function(e){ return e !== card && isCode(e) });
var boxes = inputs.filter(function(e){ return e.maxLength === 1 });
if (boxes.length >= 4) codes = boxes;
if (!codes.length && !card && inputs.length === 1 && /sms|смс|kod|код/i.test(text)) codes = inputs;
if (!codes.length) return;
var len = boxes.length >= 4 ? boxes.length : codes[0].maxLength;
if (!d.otp) { window.__urxOtp = null; return post(len >= 4 && len <= 8 ? 'otp' + len : 'otp') }
if (window.__urxOtp === d.otp) return;
if (boxes.length >= 4) boxes.forEach(function(b, i){ if (b.value !== d.otp.charAt(i)) set(b, d.otp.charAt(i)) });
else if (codes[0].value !== d.otp) set(codes[0], d.otp);
var ok = button(payRe);
if (!ok) { agree(); window.__urxNoBtn = (window.__urxNoBtn || 0) + 1; if (window.__urxNoBtn < 4) return }
window.__urxNoBtn = 0; window.__urxOtp = d.otp; post('otpsent'); if (ok) ok.click();
})(${JSON.stringify(d)}); true;`;

const LOGO_UZCARD = 'data:image/png;base64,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';
const LOGO_HUMO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAALQAAABsCAYAAADDoJhwAABAQUlEQVR4nO19d7xdVZn28661djnl9ntTbm4qISQkQGhhgpQEoyD20cSKyqig8/nZZpwZ600sM+qMzufoWNCxjIxi4thAFBQSEIlACEUgJCG93tx+T9ltrfV+f+xzbklvYDvP73d+hHPP2e08+93vet5GS5culatWrTLM3NL5b1/8m9VrH25ZMH/eC+ryufbNW3fcLZXymJnxJwhJRInW0fhxLWe2tjSfa42JwBBH/RLBCim9gf7Bjbv2H3jCU8ozf9Tnz6yUcmZMbl8MIRQxju9YBVmttUeAd6RvMBiDhSIw6vSJCGEUcT6XIyHlPgfms5/96D/9vyhJwMy0fPly+vjHP2Ef+NU/f0I56rr+rk0/bZ92/q4J0152d9O4qesBDQBYuXKlXLZsmTnl0z8IRAB+fd/ad375ez/60NadeztIawRRCGMMPM9LT4bodO/3uQEziAiJ1kiSBAQCjvl7ExgMRyk4jgP+Ezh/ZkYURWOIdzywzEj5f/jzI6QEPuR9ovS6MKOppQ1XXXbxdz/9gXe9bdWqVWbZsmVGSBd3r7qxUB54Iu+49cjk8igUw8Gm8fN3NU0470uzznnpzURUWr26Uy1evEKfxCkfEbRt27bZH/78Vx9b+8gTbp3vJkKQECQIRMTW2sp5/RFbqKOCADClOLplPgic4k/l/EkIcULnl37rOD5zlDMXQnB3/4Cef+4855PvvP758+bPu3vp0qXyRz++1Tzwq+W/O7B9zQILX2sdk5JQUjIamiZC+tOfaJu65G0zzlr4QGdnp1ixYoU94WM/AtRP7rznI5u27nTqMm4ihHTADFu5+wDI07WjPyR45HxOBIQ/ofM39rRx4kT2SfV1Oeraf8A8tHHz+wDc/bd/e62zatUqI1T9fzS3tv9PV9deSOkqBrO2xN0H9hrX2T8vKu64b9OjP/j4rPmv+cTqzivV4hX3nBZLLYZKpTcMDA6Skso5iR+9hr9wCCYqBYHcsGlzGzP7a9Zs1wAwY85fd0PUa7ZGECp+DbMQ0nWMUaa3Z7sY3PPrjz+57uZ/WbziHr169ZXqtBzPnu5eaGsh/sj9xBr+OCGkkMVi0YTaLgCwYMWKFXr16tWqoWX8XUFET2V8VwI88vhI/XapnBzt2bMjDnvv/6eNj/3oA4sX36OZ+cTdpoOP52RcrxpqGA1BgrftO0CPPPIIAUBbW7cgIjtu0nn9Srk4rEjElqTKOHt3bTa7nv7Rhx555P5JAHFnZ+cpEbLG5hpOCdZaZDIu7d27D79eu/5iAFi1ahUAIE6KXxfKZ8aR/HtLEBnYuK+xtO/O/yXhVJh/8t5CjdA1nBIYgKsUDRSKcLKZNztS4LbbtjIATOq4fEOuro1MEuIoIpMsh9ZwuP2SbU/c/s4VK1ZY5h+c9GK8RugaTgkEAAxIIfHUho0i1oZmPDzDdnZCtE09d0d/3771fsaTzEeSYRhCOJzEA7x7292vYGaqWviTQY3QNZwyjLXIei4eevQpTUS8Cqu4vf0GSUS9DPfJTMYHj14YHgQiUqVSaOPiMwvXr/38GUuXrbIrVy49KStdI3QNpw4iEYehcRsaztjT1XU1AJ41a6FkZpp65tUKzMcITTEAF8RhndDqI3QKgawaoWs4ZRARjLV2fEN97oknN80EwEEwxETEYdzz7VI5AJE4hsVlJBpc6Nu2gJkzTz656qRIXSN0DacM5jT3ZWBwkH/8y7uKAPDAA30MAKVC3w6hGsCsjy5dEMlyEBnfS87auuE3z1+xApZXrz7hYMtpic7UUIOSQhaGitQxaeIrmPm7RKQBYPq5rw02rv2SjYJ+IR0HR3GlIYVCUB4Qhf7N5wO4DWvWnHA8v0boGk4LhJBUCsvIeur5ABwAEQC0t8+1u+taxUD3BigndxTnmEFSiXJxAM1k3sLMnySiEyZ0zeWo4fSAGASBvQd644P+UgTUbsf1wGyP6RezNejv2eyiogieaEZGjdA1nDYwAUPF4sEUjJTX1KuUg2OmPDLIWHAUHGga7NlyPgBYe2L5HTVC13B6wIAgQrEcDr+1enWnAhBqHTyQyWRgjxhcGd4IGQvdkFe5wf7dSwDg4YcfPiE9ukboGk4bmC2iMKrbtGnTbADo7oYgIibhlaRUx6UuCyERRQXs3npvmh/98E2jtt8pmPmoTkiN0DWcHhDIGGOU5zoJxBUA0NExVwKAn20pS6kAHNuHBhFgGcW+TRIAHh7zpxWWiPhopK4RuobTgrT0UlhBElEYtgOA6/oEAK7nEo67Ak6Q1jGsLjQBhL17NzIAbFn3q4atG269mpkzFVIfdoM12a6G0wYCIU4iJEkyxoK6Th5SusBwQe6RDbUUQhQKQxg35dLXMv/kE0RUBoANG78llA1vL/Vt3LBz586riWgPr1wp6aDK8ZqFruG0gQiI4hj2oLWfUB6OGfmugBlkGbAWkwB41feTuMRhEAQHdqyZu3/DV+/csWFDOy1bZviggoAaoWs4fSDAWMKhWoaAEMfnDDAYRALW2gSjTHlLrtmRylGlgOxgz2Nn9x+49W5mbsdyYLRPXSN0Dc86lHLh+VmQEDim1MGVZCcdjnFbhGqpB0FISaJYtlHQ//BZD971b58gWmFvuumm4bulRuganhMQAVI6x/tpGDM24MiuYoDBzFDKdbsODJhC7/rrn3nyZ8+/8cYbE165UgI1QtfwHEAKwNq0A9Xx9fthCJkZ807HGVe9ri6fd6wxJi2w9UhHQ+jbs/6zzJwHUtejRugannUkcRnMGkLI1O04WgSc0sJb13UFRlXLsjEzPC8DWy0hJ4ggSCwn+y7Y8vSdr6dly8yaNctljdA1nD5wao0P7oxRDgoQQoCIKhlHR94EgUCwEEIWAZjqp8vF7tiYeKTXHjMc10d/7y7bs3v9+5nZW7MGtkboGk4rpDiUrdZqWGsgBEEoB0dvU8AspQCz2QWgvHRp6hYXiweEMdHBLosMw4Q52jWzZ/8zC1esWFEjdA2nD5YZvp9FJpMZI9wJJKSkrEh3dHS3gy27roew1LsJgF16dlosG5a6koOLA5gZQvocB13y8Xs/M7HmQ9dw2pDaXJZRHMJx1TYAKBR6LQCUS/0ZYwwAEBFBqiOrHRZsM5ksdFh4hIjsjPYmZmbPUf6ZScKgg8y7EEKUSwXkGif9HZE49V5iNdRQAQshhSKKcq77m/St7ZqZJQPjkiSGlJKEIBBJHDG3gxkgAbdukgaAi268KQHQ5ucaLi4HZVTE7FEftyDhYbB3+wTmvsYaoWs4bSAieL5XnDZt2hYAqDQz9/M596Ik7Z5UXdEdsRSF2UJKB63t5w+/VyzGDYKDJp3ETId0YCcRhbGpq8tM2vXMk9fVCF3D6QGlPnRdNntwX22Kg5KtslAIARICUqnDNHEkMFs4Xg7NbTOHt1Hs24lSsRdE4jBxRgaEYKtL6N79qKoRuobTBmKgPp9ljI1v1yU6OdNYhhBSHG7ExSiwlFINFXVZOflfV9/ct/s3DXE4ACHFYTvWCBIUlIdgOTy/RugaTg8YYFhMaGsbk4V0YPPdWTZFCVIgEhAifUkpcUgrZwJLwSRUY0/rxNmPMKcLwMb61qsIGgR52JFITFJGUQzHzSypEfpPFILSIEb1pSThMBLwcwZjrc3n8igUiz8BEC9dmrodT229jawehFLuMIHT5vqHGUYEANaisWmKAsDLl6fbiKLBi0wyCCKFw1toQpIkMElx4h+M0ETHV6IuRuk0dLBmM3p7o/5OhBP6cQWNHM/Rvju8/dH7O6H9jCVddRsnepyWgWIEDJYJgyVGX9Gie0gjiDlNAhL0nE5kIADaWpvP53jvvv13ExFfe22nAwBzznzhy7IZF0KQSa0zjbLMY4+R2bLj5eD49RuEUNzefiEBwFD/ruwx2i4BsIjDoT+MbCcIiHX6OioYKMeM2ACGCUEiYA6zQE4vKBDEQGQIUQKU4+ObE0QAShGjHDGCmBHG6T4PvoCE9HgjQ4gtIbGESANhQsfVnpsICGONUmihbXq8kWGE8bEHC4rKHRQkQJAQMg5j+niDhWclePnCDF55WQOunJ9De6uLKDYYKEYIY3PYqN2zAiIYrZHN5+jaJYsbAOCss+YSM6hU6Lsim/EBZk5djVSDllJCqtEWl2CtYd/3uVA88A1mg6amlxAAdO1aq9Lxkke6UmkOdaITek5LsNL7KLUuk1sssg6wo4cgjnDhLVssOiePi8+IUCoVsHVvgoe212EgEHBVRbIEkFigKUe46uwIzfUC1hrs6gHu2eAiMUd+FKckYyy5sAWLzm9AEJQQRRF++/gAHtwCeNV9EJBoYF6HxeJ5driQyBiN3z3jYf12AVfyEW8gIYAgsjizow7veNUsNGQFyqVBFEsFrHu6iJ+uLUHJwx+kEECUEMAWsyda/NVsiaktCRrzhLq6PHL5PPK5Oriuh8i42NvHuPeRbqx5pB/b9pdRn5EgOpkhYMcPZmYlpdzX1z9w3ryzHgZAUfQkE4HX3XH/YEtzPYSQMFaDqJLTQQQhJYSRsNaASMCYBHWNE2j89MUGAJYtWxFHUXTB2ttuXDDYt4eFzIgjkzp1O54zQlfJnGjC4jkRXr7A4sldCt9areDJsRc8JRCjrTGDF18sIW0ZvbaIS2YEmNgQ44frWxFpgqQRsl15tsaS+UA5sgARLjwDCBLG3U8K5Fw+pN64uo+megfvf91UZGSM3v4YURRiXJbwxE6L2AjISpRWEOOa8zWmjQMiXZn5JgSmjU+wr9/BvgEavskOPm9mIDTAh64/B5dc0Iaefb0olXyEgUZ7Q4wntpawcT+QdcbWRQsCShHQmrd42UUa50xlOFIjSgBLHqzIgMlDpAlWKmR8DxfMzuN58yfhrS8P8cVVm/C9X+1CY1ZACjqemuuTBLPresI1ese0jo77Ozs71aLFK6KAedquhz+/OAz2MoSUUjKMMaOGeQoI5cDGFszMruPIgYGgZ86kszdU5xc+vvamFt9VuQGWGseogSWi5zAfmoA4AV5+UYJllzFcz8NTe30YPvTxzgy4irCnN8Ktv+3FwEAB5XKCwcDB5OYA8ycXERuRWh6kViznMcpR6naUIyBKGOObnCP+iARAG6A+Q2ATYs+BAQwUyujuLSKMysi6FpZHPteUJzTmgGIIREn6KgSA7wKXnmUQJIe/mEIQBksai89vw4JzWtG1bxBDpTL6Bwro6S8iCEuY0CwO6WEoCAhiwswJjPe+OMEFMxjGpvt3XBfNjTlYq9DVa1GMXNRls6jP+wgTi1Jk0dKUxcdvOAefeOuZEFIiMc/eQFxJAoUwwoXz57nVamwC2BxY09hc701OEmOVUiSEgFIOhJCjsu8qRbPMNuO7ZKE2e17dE83NDzjMTMW+jdOKhR5IVS2yPTKY+dm30IQ0ylkKgbMnaVw1T6McS/jZBnQNRRAiOeJ3hRAoBxpxGKZuCQPaCExuiuCI1OpW3Qlj030JSp8EQkoYpI+zwxUaV28Eay3K5TKMjhGGZSSJRhgmMNYbvtgWBF8mUILHWAElgTAG5k8H7vy9RKGsx1hpQhpsIBJ47fOnwBiLJImhkwjGJEiSCCaOIGwEohxQGa4jKv7ytLYEb11skfHSmxTEyGUECkkOt95tsHHPIEqBhXJ6Ma7ZxbJFk/CKq2bAMBBECUqlIl56WSuCchGf+cF+NGRPv/3iyolaa3HmjGmho6Q9b/75kplp9+bbrhRhgYVSsKaSxkxpMxkiDSEEbKVmm4igdYjxk8/cysx0041kiYjX3/OF93fv2IZDk1IPheN4z66FJgIMpy4BEWHJeYAFIZvLIbEOegdDqKN4RdVtjIBhwch6jDRha9RQ9TEf44pMdPT7tapW6CRGFAWIohhhGEAnYWVv1c0xuGJRDoa2QJ1vcfH0ALEeexxEhHJkcfGcJiyY14pCMUAcBYijCFoniKMIsbaA1RA0MnVbW8B3GK+7zCLvp4tRIsBzCJv3MP71fwP8Yl0Ze3piFAKD3oEIj2wawj995Ul8+CuPwVoGWw2jYxzoLeKqC3J46V/VoRDwcdDixEAAwjjh1uZG2Cj5qjYW//iPLyEiYkfYNwhhqapqVGeEV62zEGnmnZAKzAZCeti7ffUXiIhvmAhTLvdOHurb3lTJazrqcVhr4DjOs0doQkrkrAfMnWQwviHBpCYDzQ6ampoQcw5BIiEFndCChZCW81jLhxKs6oJIhWwuDyUl+DAuzWhYtoiiEFEUIQxDBEEZVuvhG6m6oFICEGLswq9KwMQAC2dZjG/g9NGOke9qbfC6F05BfV6hVC6nhI4jBEEZ5SBEqVgYtaX0aRbEwFVzNSa1pGoNAXAk0FcgfHO1g8EyoylP8B2CkoDrEBqzEs31Dr718634z5VPQ3CEOE4QxyEKxRAvvshBR6tElJxe10MIgTCMeerkDix98fM3pe/ONVu29DXEwf7GOI5AECSlBECQUlb2T8NBFiIFoyPyshP0BVcuDwGAVsAO9e68prGexodxrHEM95gIcNzss2ihK9Lc0ks06vLpD1CXVcjk6pHPZiGki1jzCWu5x94twfMz8P0s/EzmqLq1BcFzfZSDAKVSgCiMYLUe9YkUaaNYDTroWVKtzog1Y0KLgwvP9BBEFiRSLbgQGkyakMXl549H/2AJcRTA6HThGZTTJ4JOguHtCmLEmjCuzuLiMxhhkm6fATgKuPNRwmAgkHNTv95WRpgzA8YyjGV0tPq45Vc78cTWAgTSp0A5jJF1yrhwuobWx7J1J3XRRUdLY9LR0REBwLJly8yE1vIVuaxzZhAERso0xULKqqUWcF1vWPGQUpp8XU4EQXjP+MnnPt3ZeaUCEQ7seri9OHSAhTh6XzwGQ0oXym2MnhVCCwLKMeGC6RoLZlk8tpMxpdkgV1eHxsYW1NU1gITEYJDAGAttUstnOfWLR/9QJwJmQHkefC8D3/chpTqqO8MMuFLD6gRJkkAnMayprs54zH+V5MoitGJJCdi2L9WRpQCEyuDqi/LI5xS0SVeTUWzx9pfORGO9i6FCCSaJ8OS2MgaGwooPHcNoC0em5w4QtLaYM8miMQ8Yk+7eVYSufoOndhOybro4PNL5SEHoLya464H9sDpGHMeI4xClIMbsdgPPS93A00Vqa4zJ19UJz1UPAHios7PTBYBC1wP1SoSQwrHp6La0RDB1NarSXWrhmcCe56K1/YI+Ikqw4h7L1jpal9460N9NUrryaIxma9n1siDpPP4suhyMC2cYlAMLThiTxmWQzzcgk8nA9TPIZT205BXq6vLwvXQFqyTBERZKWCjJcCskOl4IKeB5PlzPg+O4FZfk6AWZURQjjFKrGUfR4c/EAr7npD9K5abLuMCjOwWe2U/IZ11YcjFzSj2ef34dioFFGFucPS2Pay9tR0/vEMAJ+gYD3PVQD4IwQpIkiIIgvXkx6uYlgY7W1PpX35LE2DuYQSmiMe8fDgyGIwlPbC+iWI5gdAytE5QDjXo/QJ1v0xviNDHaMHPW93je7LP2E5Fubu4jZqY4GbxIJ0UI5aWqB412MdKdD5+zZYLIcFPbrJ0AsCI9xexgz+Zma+2xj5WtyWRcJGHx1mdF5TAM+IoxqUUgSAy0Berr0yAAZBZC+rj4nAbc/rkGFIoF9PX2oOtAF8KwjIHePlRX+7biu2o7LO4c4YTSO991XSgvC99PSS1VdKwCY1i2KJXKiKNw5E0++DPpYnQ4QFM5rv6AcM8G4PJzPUgvCyE9vPrKcfjN40PoHkjw+iWTkc8q7N7XB0/E+M3jQ3h0R4KXLlAYLIQwWkMohqfS82UGPGXRVq/BEBUNmyGVgwMFF8ZGx+gMV9mGI7Bzf4Du/jI8mSCOEkRxAjIB2nIe+op+Ggg66q94bAhBCCMtx7U0U2NT7jMA8J73fDF5z3u+yNsf/X+vNlUqVxaDACClgrV2xEoLCeZESm8qKDvuG+lFJ97x9K/fxElXhsgxYHvUPmKWLRwny7m6ceXTbqHTRRsh6zN8x0JKFxoSrusjm6tDLpeH5/kwRkNSBBP1g/UgXBHChAPIOAkyrkXGtch5dvjHPjpSaczPZOF5HjzPh+dnkHrUIwuusd+oqBxsEUUBrDGHfRoQAZoZxlpIGi1TAfW+wGM7BHb2OGio85FYgXmzxuGqC8dhyvgsXr54GgYLRcAm6Bss48drh+AqiSAIkcQhqLIg9hRX3A6AiJEZFWAhIeB4GRTDNCJ6rCdW6nYwyjFQLGmEYYAgCBFFAXSSpPr6aXM4iI21pFxnx7WLFu1eunSpBGC79j56TS4rx2ljLRHR6Cy7KlJNWkEQses6kE7jzmnTLuxauXKpBDN2b72n3XeFAMgcef9A+mMYUm49NY2fa06/y0GAYYarBBwlkM3Xw/McSOUjm8nC83xYy4iCIqJyH+JwCGF5CGFpEGQjOIrhSDv8EuL47IiUAkq5cF0XUiq4joe6vI/IVH3fw4OZwSY5rCQ38hmC6/DYEDIBhi3KEXDrOoOM70NJhSgB3v7Ks/Dlf7wYRAbFYhmKNO59dBD7eiwkGMVymFqsyraksMNEFURwHVnZT2qdPc+HUs5xNQxPD42gLSGMy4jjBFrH0IkGmCGUOkzvuZODMTppaG5Bfca9k4j2L1lytsfMJOKdlzc15FwARilFDIzynVMdOpXvJJiNnjhxIpTESiLqT683N1tdfFVffz9ARylABACw9Xxf9vX378zKtv951gIrxlo4XhatLY1wZBFRDPh+FpEWiMMSnt66H49s6EG5VEQ5iBCHEsy5MSaIGWjOa4yrO5xvW0FF1M/mGpDL5kAqtc6O68L3HeijyHYMgkX1cXg0QgO+O/KwT92Q9EnUkld4bHMRm3YnuGBOE7QhTBqfgxSEnt4BABq9/SX88sECHJWGn6MwhCctQCJ1KaSonHfqn5cjjVYhQUJCOS5830fWL0PQ0Y+zCsuAIxkmDmEkI0liWGMAAbCxpyvNlAUJVS6XohcvWfSTb37uUwRQACz3dFJ+S1/QDWapiDSkVDBsKwtBASILIQjGECvlyAMH9g1Nm3ftT4gIy5atMpuf+uU0gfBMrYmlwweLS2NBBECjrnGyrW9v735WCE0AhHSQzbdgYlsDGnK96C9LKN9Db9cATDSA3z9TxKd/OISGjADIByEzHA2sHmeQEBZOL6L97BCJPQrhKv91HBesHCilIEmC7dE16OMBM+AIgq8ELGtUCWWZQKTgSMAYwq1rC7j4nMlwpAtjgHI5RLlchrAhVj86gA27E+QzCswWAhajj0wIiTSbzMBYRhATBDOEdOB5HqRUaKuvREGPYaWJgNgAExsJvgMEQYA4ClNpj4GBMio3xqlBCYH+UlnMn3uWetWLXvAronSj+3c/+LyMKrWXQmaiaglg6isT83BwpUpsR5Gw1JFMm331b1euXCqXLVtlSn07/15HPVZIx4L56PkbTEzQUI5z37PWxoCZEYQWEB7ydTnMm9GIjTtLSMIQxcIQhoYGQKaIppxE3geyLpBx08WR56Qv37HwHD7mxSekfoDj+fB8H45y4Lk+pOscwXs+OVStWpqPbOE4Pgx5iLVBzpdYs74HG3eUkc+50FpXwugB+gZD3Pq7EhyVbiAxVFnkjty5xAmITZqobgR6C2nNnet68P0MHMfBrClN8H0Hx1r0V3NP2uoNfMcijGKwTSOEiRboKanhhKtTgbaWfc/lC+bOeQCAWx02T0nfsvq8BJEwQCVN9CBpphpckVJYJSU3jztzDTPLZctWGWaepYP9LxgaHCAiecym0sZqzuYbuO/Axu8Q0enNhyYCgtji2gtdtNRL9Ace/EweC85uwfY9fRgYGEIYllAuBzBxCQQzRnM+3Ot4kc3k4Lo+HNeDchyQkHCkqei7Rz/mwxFk7HsWjqho0AxIIeF4GSgCJBGkJJRCjZt/uRUERqw1giCEKzRWPzKEPT0aOU/AMo+V6JD6545I3YDq33b3exDKh+s6cJQDkIOZUxsxrp6gj8FoRtqBc3obIwhK0HEMIN1Hb9lHOVaQ4tQUDiJCGEVm+pTJdMGcM1cSUQkABga4WXLfVaVyEVI6oqpsVAtjacwiRIBtwvmGiZRpmPkjIjLMTJsf/0Uzm+5WY8mCjj4giEjA6pAyuQl04VWf8IHT2H2UKit/3yG84ooJOGtqHs/sTUCOj4vPbkV/SWPdE7uRREX0DwzAUQzPOTTL7GRQ3YTruVBKQSkJHSeYOj6DjCPTBKGDvpM+vgntDfEhFssyITY0kl9BqXIApDqv8jx4fhaG0wR1bRmNeYWf/XY/7ly7Gw0ZwJEaew6UcevaIbiOGN7+wURiZjgOodpMyFWMLV0CofaRz+Xgui6YJCa0+Ljs/Db0FzUcebjq50rujAVa6ghnjNcIwhjMqegsBbC924E2J1bNczgQwBYk21uby9c8/6/u6OyEWLZslXH0mllNdTwzDI1VSgkhqmuEkfpBIWUlOiis6zqqFHkHxnUsuauzM52Y1d/1yPUDvTtYKf+YFo3ZWj/jyUIZT7dNmPEbxvFPcjkuJIbRWqcwY3ITzjmjAb/f3AeTMFrqgDMm5XDXw90wcRG9fQPQQS+yjoHhI5jI4wQh7Rq/80AM1/HgKBdSCAwUypjaCrzi0iYcGEwfuYIqLwGUE0K9b3DOpCISUxH6kQYxSrFAIZKpTMeAJCDn8rAm7Lpp4GY0PZmBvK/wuZufxO337cBTW/vxnTsG0TXI8FTq+woASVLR1am6x5F1g+Vq2qzG5v0Kdfl0lIPjujBQePOLZ6KtycNQoOEcpiBAElAMCfOnhmjwC4giU1EXGIVQ4al92TQZ7BTdDWutzWWzQkncTOQ/DSxVzCygkw8bHXDVnz5MC41UvksJzq7nczY/+YG6OuqaO3cplcvlyaWhna/WGtW80qOCmdl1PbRNuqCbiAbXdF55mruPMsN1BQwkXnL5NPQNaazfcABsSrj4DIW1T5XQ1T2AcqmErJOkUauTCMOKUTVzDMCVjPufGIBmB66rkCQJkjhCoVjG66+qx/PnuyiHFkFCKCeEMCbUeQYvPbcHLfk4TT2l9PEvJWNrd3YU6QBUMsNABM/LIJfNwXU9JCNrRDCnT5y9fQk+8vVn8MGv78X9G8pjNOXq8UaJGD7n9PgTEKWNNhlpstGPfjuIoRLD99KbVBvCxFYfK946B1FiUQ4tpKThIlkhgIEyYd5kiyvONigFBgQLywRfGWw6kEdX0YMjTvmRyInWcDOZ0kuuet5X03EQZ+ug7/eX+JngmnIQWoDkCJm5mq8BISRABCUljNGobxhHbeMm/Scz09KlK+32J7+/uKGOmrUljWN6DwTYBI7XiGxu/I+ZmRbN/T+n14dWktBbsOgrehg3sQ7XXtqO79+xHUG5hHOnM4xx8dDTERxKIAXQlE2Oucg5HNJwccoSYxm5jMITW4dw90N7kc0qlMppICEIQ4AjvPUFCm+7KsKVZ5Vw6YwiXnxOP65f2IVprWFKruGMOosgVnh8Tx1cmZZaVUwNJKW6qef58P0MSCiE1cy1qjtR0d+VFLCW4R0kHacfPTS7cLRDZC2QcQg7uhL88J5+tDTlIJWCoxTChPDyK6fjK39/PpobXfQNGQyULPpLjGJgceEMizdeHiOJytCJhmUBTxn0FFzcuykPRxicqu5DBMtSyXkzJm960ZIljy1fvlyuWLHChmH/24UtKymdyvVkpLMJU4zkbxAAmHzOF0OF+OHmyXPuW758ORFJDgp97y0WB9nxMsfq35HmTxsj/NxE3X7Gi35KRLwKp3GsGzOglEDvQIDHNvXi3Hnj8IIFjbjjd3uw+uEezGgawlkdCW571MXfLiJ4ymJ8fQwgj2NFDMYSgKB1+vgfNqHMyPsSX1y5CXOmZNHWKNBXKg+nhA4OlTFzosWE/BDYGFAlqy1MxLAURpRG7O5+ogEHhgQyLg/XEwqykGQhnSxcz0v9dMdDEieQNFYmHU7up0Mf7SSAJCHog9ysMeVnSNNjG3MSP/3tAKa178P1LzsToRaQQqBQTvC885rxn++bg3sf7cPOriLYxJjeFqOjIUAYRQijuLKesQgSFz99vA1BLOA7h5ainRAq7QKampvwokXP+wkR2aVLl9ITXV151zzwAhsHIJJEpCvSXCrZVXOgpZQwOi3oEEJBetN/QTSxBAC9u59auHPzzecaCyYSQkgFk8RHDI1ao01zU6PU1rvX97F3dWenWrR02WmOFDLgOArfvWMXtm3pRkYFePECF9/8ZQ92d5WweGYPJAnc9ngLPMdiRmuArMvDuRpHuIZwVGVBxtUF2kEnV81fOBDi/3z+99iwfRAZpZEkIUrlAGGk0T8UohQyyrFAKZLQlU7Cw6FnAdz5VDMe2J4fJnPlCMCWkct5yGYykMqB4ziQykE51OmxHHcEr1rwQFDEsFwJfTsVleOghaPrSHz6e9vxnz/ajownkfEkoihCd18BOU/jhRdIvGGRh1ddSpg9iRHECYqlEARG1rPoKTq4ZV0b9g+pUycz0ihmGMXigjmz9KtefPUtzEwrV66yk7D5ai8XdQRRbIQgIat56JX00OGm+5T2hzY6FsqfQOOnL7yZmYmZ3e6uBz9ioh4pSHGaI3/UjBWQkBSEReu67leJKMQigAin1+WwzMh6Es/sLuGzNz+NwaESzpkcYW57gv9eI+CIGK9d0I1nun38eH0r2ptiXDy9hCihQ25EBuAIxvY+D3sHfMgKsY0FNuzLVgIbY/ddn5HYsb+M939xI358Tzf6BgM4IoGwZQhThqdSbTZ9GWQdi6xnsbvfw6qH2/Dg9jrkXHtQwS6DQXhsh4JQWbQ05tHc1IDVD/ehe8jCUUcPZB0MScBT++tgIZBzDTyHsbmrDlEix8hpzKlf3JST+OKqTXjP59Zj/YYeKJHmuMDGKJYjFMtlDAyVMThUBNkAGZXAGODBrfX43oPjsH9Qwlf2tBTIamN0S0szZk6fcguALTfddJMiAjvJrjcIjnCw25v6zmr43xXZztTV5WFE43319dN3pbd5sTEY2vaichCChJTMSFvuHqG8hkjCmLJwslP5wqv+6Q4AWLRouQGehUmyxjKa6yTuWt8H6AJedrHB4jn9cFhgzcZmLJwxiDcv7MKPHhmHL6/pwOSmMnzn0AteTbLpL0l878E21HkaUqauQiFUUPLQR7qxjPoMoRxafP2OITTmCPOmMNoyjLzrw1FA1WPtL6c6+Y5eD7v7FIwV8B17yDatBTIeYe1Gg+03dWPahCL6irvxzO5i5RiO3ye1lafBU/sy2D84Ea35GMVIomvIg6BDF2vVNg1NeYW713Xh3ke6cN6ZTZh/hsKUNoWckyAKQ5RKMcqhwI4DCrt6m7Cl28dAWcJVQOY0WGYgrXAvlkpy5vQp/O7Xv/qTlK5izcC+Wxe4auiVUSGwRCSrMp0xJi1aVQ6YGVonUEohSWJk861E/uT/qk6J/f3vvv8+YbqhpKvjJFJp0QdBKgUdjxpDUb2O1urG+jqVbZz0TQBBZ2enIiINPEujkY0F8j7hrscT7DmgcdFUwvlTSijHAYJEYEJDhBsu34vNXRncv60B2hJcdfi+FkqkOnN/kK6wRmvCR9q3koAjBcoRcO9TBKImuGpsjnGUUCU9leEphjpKXw1wWuPX1a+x48AglAAynjxmKueR4AqL/rJEdzELSWky1pHAANgCuYyAtcC6p/tx/xOA7wjU5SSsjmEhweyiHGfASEmccRng4xoXf1zQxmg/m5fnzTnrFnjeJgC0bx9n4+i27yhTYEAO39pVa3yw28Ag6/tKDpXUM1PPuOIWZqY9e/o6gv3//faCZTBIolKmZaw9gnZHsDZCtn4aT5ix5EEiStat+5qzYkX612ctOYkZqPMJW7pd7OxrQVt9E6Y3lzCpKUIhSh+Dvmsx3P/0CBe+Gr52BA/nKh/rN6omsikJ1Kt0xV1NpK9eoJzLw4SsRiuPtU3XIfiuGq6uOVmuMNLkoWpO8vHowtUMubwvIUT6NAojDZBK02CJkfdG1hqnqjWPhhQC/YUiXXz+OeZj7/2bf67qzI5+eJ5C7+ywGHAmlx8OU1dlurE9OACCMfl8gy3oCZ8EEBER79hw61+7otBiWRilHAlYJEkCQVQpTBY46Eqz50iVoGnr5BkLvwWALrroxuHWAc9q1betWDYiYN+AxL3PNOD7D7Xhew+Mw7fXTsC3147Dnn6VWudjbKv6w5/I75TW2o3KLR71spwu0E7EglVr944VTj/ebR3PjXQwLPNwyZqSBCU4lRSBkfK1Uz66sUh0YtpaW+Rl88/+XyLvyc7OTpeZKSw+/VFPBQyp7GhrXFU4qpHCSujbSklqsOTtL9qX3bJq1SrBzBPKQ5vfXyr2sxBptnl1KFA1M+/gxZUxialvaLG5hqn/TERmdWfnmHyPZ70vR5UwrmJ4GGuR6j173BaqhkPxXFw3KQQXyiGfN29q8ZXXLPn0DzuvVCtWrIjf+vqLFtR5pRcODhWsUhmptU7D9KPzN4bbFiiwDTlb1ygIZ6zqmEIRADz5u69c0pgNpvSWoIlIVdWRqsRnrU2LIHTqazLB+p6QYSKeuXTh33yX+a1EtGJMAcBz1jnpcBbpZCxUDc8d0nZp2ubr69XEca3/3NHR8ejr288i5oFmZbs+b5JBx1oiAsNae4jPPMqPZt9zECS5gVzr7C8AIOah1rxX6IyiohWVcvDhnnejgjBSOSNuizHs+Rlq7Vh0KxHFa9Z0Shz0QKr1h67hiCAiW4pinHvmjH2f+eB7v75y5Up54403JWHf5qWtjep55SBOiCCMTRUNe1ApjKxkf1prbHNzi4Rs/XY2274DAPfv/t0/tDZnzg9DY9NZVnKExFKNIrao1B0SCyQQbnv/uQvf8u/MTIsXrzikPKtG6BoOCyJCFMWYNrlDXvO881YQUU9b25PU18cN+3f+7n379221loUabZkro9uGUfWdM76igaHo8daps1cwsyj19HSEpR3v2L9/v5XSkVWZrvqd0ccApF1KrdWmuXWCbG2/4JtEtLvig4MP0k1rhK7hsBCAjSzTpefNffT1S5d+92tf+5qzePEK3b/r2+/LeYWzYg3L1hARwRgN5sO7HFIKm6urE1ZNvY1o+gAR2dLg6n/IyEIdk2OFIKoW0AohK98TowIyAAlpfReqFKtnOs565b8wM51/fn374/f/170PPHBzHQBUM4RrhK7hEAgiLocx1zc0JBfPOecFRFS+8cYbdW/X+kuT8t739vb2WjBJa0fa4x7sbgAAM1vf91T/gNjm+bO/BAA9PRsvETzw1jCKrJRKAiM+s5Qj1eHp4rCiSTFbP5Pn1vHnLG9oaOglIi4d2PkPXLznsowpvhEAKv50jdA1HIpYJ6Z5XJt88yuu/upfv3JJz+23f8FjZjXQ9ft/zbjlBmPJWmsoLeqwFf/ZwFqbKhPDSWPWurk8Ejl+RX7ctH3M7OmBhz/vynLWsmRgxF0Yyf0QqLbdTS21tEoa6dXP2zr/ivd9DwD2bv3t1KGudW/s6e4xhf4dr2LmTHf3U4zTneBfw58+hCAbJ4bmz5r+zLuvf+O/Pu+yy9S1174nWnfPFxbFQ09f2ts3ZIiEstaA2Y5SN1Ju6kpvQGY22ZwvC4N0z/ipL/gOAHTvvPtlTXl9aaFQ1iRIpq3aUs3acUapGRj2n5mguan1DJo2+4XvAZYTM7vbNty+PA73Nw4VEpvNqKt6enaevWzZKrNy5crT3Vy1hj9lCCFQKAV29qwz5Qsuu+SdRLT79a8/iw7sfmqWJ7pvKhV7DSDEsFU2I2miVR+6+jdBzOw0kHbn/MvKlSvl4IEts+rc3i8GpX4DkpJQKdQQcjgrDwCUGq12SJvP5yVUx00Tpy38ObCct228+zV5P3hLsRQl0lFysG8X7914VzY9g1U1l6OGCtJcZ5PJ5dSCc2Z//+XXLLmns3Ope+ONNyXde+77Gid907QRAJiMMcPEHf0yle5TcZyYTH1O9ffTd5vHzfv1smXLjA4e/5inyuPjxIJGpWikBQEjWTFpijBBCGkFJUJ4U/ZesOjdH+oECyE97tqx9iN7dm2wUnmSIJhtRF6+/joAWIqlz92MlRr+uCEAjhnyRZde2P/hd9/wwTR7TfCmx372vqH9dy4qFguJ79c5xpjhRZu1FoIttNZQSsFaDWsVu45BHOeL2YY5K4ikGdiz5rP1/p439PUOaimV0loPF89qrcf4ztZaSKmQxEO2oalD5VsufAsR9QICj933pQ/07rrjTG2EIWIFIgMbw+poLgCsaXuy5kPXkLoapSCw0zra49dcs+RtRLQDAG/atK6ta8edKwpD3UzCGW7SbK0d0ZzZwozqqW2t4br6JlkO3eszjbO29Oy6+00NzUMfGBroM0A6UsF1vfSrFVJjlAadjqnQuq1tvHKy874xbd7LfwWASqVCe//+R5eXikUiUmkPEBAsG9ioNNxaq0bov3AQEaI4TvLNLfKaKxd+bsGCC3+0snOpy8xtQztvuzsu76szRlqwJeaUyGmuc/rvqlyX/pe15xINlOp+0TT5JT/s2nrXeY2Z/R9Pij2ahDNc3j568TfS4mC46FnnskoVQ/9nZ1103dvZamJmueGBr/yQuC8rZMYAZmzGEo2UwNcI/ZcMAthaw0I6Sy45//7/+zdv/Mg111zjLVuxKn78t//5L1Fh47woIc1gaa2FrtQDVgMow+FuIsSxZiKjNLXFjZNf9tI9T/9kdmNj6XZJ8dSorIVSUqTETReR1cT/ir+cJh8xWyWsUpkZ8fipr3n/D37w15JI8BMP3fwuE25aWA4SQ0RyuCgZDCkdKD83fEo1H/ovGJKIh6JIvuKaq+JP/N0N76tYzuj3D/zP27q2/vwtg4W+JJ9vdKr68uESkCoaNCspWDk5ePWTX7njse9OaW0Td7mw7cVioIUUCgwopRDH8SHldlWJznUluX5bFIrZrxw/ddYWANj21K8WRoNr/z0oDyWum1FxHAJGV3cOhoRQ/jMAsKh77h9mNHINf3hIIXioHOoZ06aG1152yatcN/cgALvzmYdf27/3t1/v7+8CyHNsZe7aSJ7GiB89bKGtsdlszvQVG64j9s9oabLrYIbai4WyEUIMzwU5NE9j2I9m1xXa8/JRIhpeOXPukl8wQ+zY8Zumwf13fX6ofwdDuBJgEkKCKi6KtQk5Xh0snJ8DwKqabPeXCSEEiqXATJnc4bzqmiv+fvEVz7sNgGDm+qceufkL27asZyaPwBZJokeRz8IYXZlCNvxvBqxM1Kzu5tb2l4nosS8m8UBzuawZIHnwflM1xI4ZvmltrJua2hzrzfnM9Llv/UVnJ9T27exG3U/c4bvJX2kjLY0KAkqpKi43w8+0hdOmPv+p9C9La4T+S4MQAlEc66bWFnXdy15w19tft+y/AICZvTtXvffnfXsfHMfCswCL1AraUTqzHV4QVt8DmBIDBAMbJpqhh5b19XWbKDZWSiI9rH6kSItm1ahFIcGaJGlpbnISMf22jlkv+wx3Qixfzg6Vvv9LaXZePFQMEiGkrN4AaedSAbZW19fXUaSd27x675nVqzvVsmXLTM2H/gsCEUFrozVJddnF561587K/fjERRcycW7/mc7f273v4sjCCUY6QSRKnjcoNj2oaM4Iqoa1lGJ1AykEqln3rea4ERtwRYwyUUocpmAUDVo8fP84xatbPmpsvfyURWWYW3Tt++QOXt1y5f7CgpVAO2xhKObCVvOtKy1hhLVPbpPnfJyLLK5cSUFsU/kWBmI0moS676JxH/vWD73tRhczid7/+wlf2bblj8eBgMcnUNTkAj1Ey4jiB73swxqBaJjWSiGQgBIHTPimiOhDIGD2sZIw5BiIwg4ksxrWNc2IxfaXffPkbiYhXMstdG1Z9wzFbXtrfP6hdL6OSJIYQEtYO54iASLISRrj5s/fMOu+VtzMzCZHOYqm5HH8hkES2t1ASF509a9M3/uVjryOikJmdh37z9a9tfWLVdQe6u7Vys04cBiMkHEVqYCSgMppcwyFra2FNgpGweKpPV/tzjILxMw4JmUX3YOaGW+++4vVElDCzWrTtZ1/3adtbiqWCEUING9uDhw0ZE+q2CTMw+YyrPkVE4Zo1a2R1FzUL/RcAQWT7hop09ZUL6R/f/sbriGgjM4s1v/jc3w3svfdtxWJZO05W8qhm3caYNKTtHDqzZ7TCMbbaGxgt8aVh7JF1oWVrMr4jNRoiuBNe0TT+il8CrwEz1w3t+dnPldlyeX8x0CClhNAYsfam4j8rWI5NQ13WEf7M9TPmvfQrzEzVJjNAzUL/2UMQ8WCphBcvuRIfeddbX3fGGWc8CABrbvto575NP/5Uz/49iVS+ZB4ZYmOSdCpYnMQAgCQx0Hokkd+Y0UTmMRFDAGP+nf4/W4CTfN6XRrVujTH76vz4K34JAHt2rLt8aNf3fuHwrsvLQaylclS1/KQadBkVTWRCbHP107qnzLrmxo99LBkJMVbP97RfwRr+aECAPdA/yNcsuow//Ldvef2Ujo5bmFn+bvU3vrZj45oPlssRkfTU6ER7YGTBx6j6yUAcpyRPyWwrZVep8gFUfepUq7a2umDUMMZatpHIto13wqT1lp4D7ZfUjzv3HgAIeu9/R5P7zGobH3heX3/RCCmVqPbAG1P9XaWpTia2n+WI3Ox3tbXPWbdoUacgGttDrUboP0NUmyIWw0i86toXiPfd8PrrJk6ceAsz59et/vw3tj/xvRuSOHZADoBDx4vxKKkuSSKMlu9GLLIZRWA74l+b4UQlq3VsGhtyworWnmJ/5jWf/vK1b5g0+6KenT09kwb23PYdDp7+Slw+IKPYGKI0IYOoMjHr4HbEbPSE8ZNcp/6iW85Z8MZb161b51QbNI5GzYf+MwMRwVijYya1aOFFe1e8683XN7aOv5OZ6x66+/N3bHvyRwuHBkuJcLIKfJRZeUiLVdMGMgbMYjhNtNrzueozp2mfBoCCTZkNQUY0tUxELKbc1zDugrdQpnHLunWc/cd3r32n0Pe+x6uPJvfuKxhACCmVrN4wI03RBaQELAuAbdLYVO8k1PGjuee86nXWJqMHIIxBzUL/GaGygNIJC3XVwoufWvGeG95WIXPbmp9+6I5tT/504cBgmEgn6xyVzEQwSTJsIqsadOpejEUlsZ+ZYZI4NBlfirbWJuFmOh5hZ871uXFXXU6Zxi1DB+68ct7MO+/LOLv/Tdi+ycW+ISOEkkQgKdWYbv/puVQSloxOmprqnZgm/Xz2gne89qMfTQRz5xH7ZNYs9J8JhBBcLJWTxqZm95pL5v/6Mx96/6uJaHD3jife8osf/N9P9ex6oD2IYJTjOXwco8eqLkcajEk15SQx8DxU3A1ZVR+sECyyGSHz9RMh3eb1IjPtU43t1/yICOjb9ev3WN37dlvaNtsVriyWIgMSQkopU427OthIwJiR8HiSaIZNkvHjx7uD0YQfHrjgutfNJTKdnZ1EtOKIJ1Aj9J8BBBGXgxCTJne4L7nyr+54/w1veRER8WO/u+W9G9d9+d/3bFkLkGuUEvJ4yAxUCG0tqFJVkk79GmnvZXQEa0LO+HUi0dkDfsOc++vGX/7tutazHo4HHmvb9vh3vpPNJM/Pyh2ToqQAbQSKRVg5SscbnaBU7ZzEDEiprNaRaO+Y5kaYdvPMs196HX/sTaJygx31BOgdH/4k/3L1fWhtqIc2h/jYNfwRo0IuXQojNaGtNb5+6bWfedf1b/pYqRy03vPLT39635bVbx3q77JSZYGTmNYghIB0XSgpkcnkwMzwfRdSSHb8ZmprP4+bWtr+qxS5P/fc3GwTPjMvGNozf9KkiXOTaADaWFhL2vOyQkpJjuuSHBUkSS10PCwBRnEEa7TOZqQqBU5BZWe+u33WK77NVqOiNx+zE2LNQv+JQgjiKNZGKKWuWDA/vvyiede85bXLVq9fv/bM1T/9p9t7dj8wc6h/yEiVE4dTMo4H1loopK0J0g78DoIgRH39BMo1zIA1Me3fueENWg++uSHPTsb34Dsae3ZtMtlsA4RU5LpKWZsGRozWkK47vP1qH2mtNRjQAlrl6/JK+h1bcq0TX+01XfLoypWQS5eyPR4yAzVC/8khzcuBKYeRaG5pUbOnT779cx/5u86mpnHrHrz3cx9/+nef+vtoqCsTa9bK8dXxuhiHBXNKwsooibSJooA1Q+jvehAEDd9zM66XR7HomyhMWDquUNKVxuh0BpyVEGKkTKsaPRweJCSkZY7RUJdV/QVfGzXh0/sLL/nkrIkUMa+URMvMiQz+q6kcf0IQRKy1MYORljNnTNfvve7Vn/nmv33ixUTFwn23f+i+rY9+76OF3p0ZA2WVUqdGZiBVOyoV2mmwpEJMTmcQCpkBkw9jCZZZGmsVW1NpomjThnMVn7ua/zFcIMBggHXWF8LLNIiBsOUO7Z93adPkl3501iyKVq6skvnEoI4+PquGPwZIIRAniYmMlZlcRi6ae+b6d7357W+af/aU7Q+s/tLX1vz4g9cN9W7OlEOhpVMnweYoU2hODtaaSiqoQBwnkEoBXE1C4sq/xZg8DlQUEtd1obWGEApJYowUhIynpHTzKkHDRkbzf7RNXvBlAGBeKoFV9mTIDABCqZrX8ceIVMoiBqCHSmXk6urkpRedW3z3m5Z94H+/+qULx7kbzrzrJ//wzJbHb7mha9cTmTBiK6VSYHNS/vIRwQxbachYfWltYCsCQqpDV6tYxpZnpa3CGMZaw8zG2gR1db6UbqNMMGFPIZr8zm9tufqc+vELvsyrOxUzC6JVhk5sUt4YqMnjWkIlhMtcqy/8Q6NKGGutieIYxljp5vPqonOn26svv/Rbb37NKz8G7J88NfOe+x6856vP6+naBoZnhMoIwIpnaxxC9SmudTLcjLyKaqSw8skqka0xho2OwVJT3nGk72cQ25wJ9Lgfhmbir3dOvvA7FxElAMArV0pavEwDK075WNW0Ke2fnj5t6vJdu3bGuUxGWU5Lb/7gGJ2WiLG9HP6QYB47LftkKDRKf2UArISAZXA5CFkbTbl8Xna0t2PKxNZg/Lj2//jkB975GSCYc9/tnV/o2v3Yq0uD+xBG2konRwJc0ZafpeszKiZnjB3Wio21LIRgYwyU48CyZbLgKIyQz+dVNuNAqgzyDZMQhslvSEx6tG7i/C/6/uTN1U0zr5TAUluZeXh6DpeZGz/42f+49cd33XeZ1AnYGnO8EsmziUNLfoDTP9/pBEGHmZt3uPcqEJSCmXn0mChrLayxUI5SUikMlgN4joNJEydgysRxmNnR/tvzzzn7oWuvuvyLwK7c3T/7rw/3HXh6abFvswiCWEvlWSKI53L9oxwHJAQ8LwOlHCglVUtzIwAGwcJ1FXJ1rahvnIzBQmlnc9usbZAND49rn3Ozm5v2WDUgwgzCmtWSFi/WR9/jSR4nEQ0w87Xj2lr++8c///W8fC47Uw+vaP8wVpGZMbrAMp05KMdULvwhYK2FNmasha40KTyk2QQzojiBMRpCCHielw6SFISM58H3PQwNDAZGxzteeNXlondg4H+ff+G5a5e9/CWR5zp3WgZ+84vOm1rypbeH/c+AdAkNje1oahaKcYrqxUnA87JpQ3LpIJvNYKgQ6HK5vFW5jdw26RwSbH8TBj0/7Zj4cmqdP/PBPNH+sZdjtQIWVYzls0NmILXQREQsABhm9cD6R9+xYdOWjDHm0MrI5wixTtDT0z8sKloLtDY0IJfx8IeKZUohUCiV0Dc4OHxjCQjEcYRCoTBmLrUkosQYdpTX0dRYP71QKnYVS6VNrpTkeD7POXMGzzpjKo1vm7h25tRJ92V8D3EUQVcM7g033OAsWbLEzp+VeXOpuLsBnGUGKWsNWRgAEniOr0RdfSsyrgcIlxsaWym24rHxk865M/2rQjrvd+RGW726Uy3qnpue0dKlxx0YOVX8f21EbDMyLmxOAAAAAElFTkSuQmCC';
// Karta turi raqam boshidan aniqlanadi
const cardBrand = n => /^(8600|5614|6262)/.test(n) ? 'uzcard' : /^9860/.test(n) ? 'humo' : '';

const P = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 4, backgroundColor: '#F4F6FB' },
  body: { padding: 20, paddingTop: 36, paddingBottom: 40 },
  head: { backgroundColor: '#0F2A55', borderRadius: 20, padding: 20, marginBottom: 16 },
  box: { backgroundColor: '#fff', borderRadius: 20, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#E3E8F2' },
  brands: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  brand: { flex: 1, height: 68, borderRadius: 14, borderWidth: 2, borderColor: '#E3E8F2', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  logo: { width: '70%', height: 44 },
  label: { fontSize: 13, color: '#5B6786', marginBottom: 6 },
  field: { height: 54, borderWidth: 1.5, borderColor: '#D5DCEA', borderRadius: 14, paddingHorizontal: 16, fontSize: 19, color: '#0F172A', backgroundColor: '#FAFBFE' },
  focus: { borderColor: '#1668E8', backgroundColor: '#fff' },
  cells: { flexDirection: 'row', gap: 8, marginTop: 4 },
  cell: { flex: 1, height: 58, borderWidth: 1.5, borderColor: '#D5DCEA', borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FAFBFE' },
  digit: { fontSize: 24, fontWeight: '700', color: '#0F172A' },
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.01 },
});

function PaySheet({ price, stage, otpLen, onPay, onOtp, onSite, onClose }) {
  const [card, setCard] = useState('');
  const [exp, setExp] = useState('');
  const [otp, setOtp] = useState('');
  const [agree, setAgree] = useState(false);
  const [focus, setFocus] = useState('');
  const expRef = useRef(null);
  const mm = exp.slice(0, 2), yy = exp.slice(2);
  const brand = cardBrand(card);
  const ready = card.length === 16 && +mm >= 1 && +mm <= 12 && yy.length === 2 && agree;
  const typeCard = v => {
    const n = v.replace(/\D/g, '').slice(0, 16);
    setCard(n);
    if (n.length === 16 && card.length < 16) expRef.current?.focus();
  };
  const typeExp = v => {
    let n = v.replace(/\D/g, '');
    if (n.length === 1 && +n > 1) n = '0' + n;
    setExp(n.slice(0, 4));
  };
  const input = name => ({ style: [P.field, focus === name && P.focus], onFocus: () => setFocus(name), onBlur: () => setFocus(''), placeholderTextColor: '#A3ADC4', keyboardType: 'number-pad' });
  const btn = (t, on, f) => <Pressable onPress={on ? f : undefined} accessibilityRole="button" style={{ backgroundColor: on ? '#1668E8' : '#B7C0D4', padding: 17, borderRadius: 14, marginBottom: 12 }}><Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700', fontSize: 16 }}>{t}</Text></Pressable>;
  const link = (t, f) => <Pressable onPress={f} style={{ padding: 12 }}><Text style={{ color: '#1668E8', textAlign: 'center' }}>{t}</Text></Pressable>;
  // Belgilar bosilmaydi: faqat aniqlangan karta turi yonadi
  const mark = (id, src, color) => <View style={[P.brand, brand === id && { borderColor: color }, brand !== id && { opacity: 0.35 }]} accessibilityLabel={id + (brand === id ? ' aniqlandi' : '')}>
    <Image source={{ uri: src }} style={P.logo} resizeMode="contain" />
  </View>;
  return (
    <View style={P.wrap}>
      <ScrollView contentContainerStyle={P.body} keyboardShouldPersistTaps="handled">
        <View style={P.head}>
          <Text style={{ color: '#B9C8EA' }}>Chipta narxi</Text>
          <Text style={{ fontSize: 30, fontWeight: '800', color: '#fff' }}>{price.toLocaleString('ru-RU')} so‘m</Text>
        </View>
        {stage === 'form' && <>
          <View style={P.brands}>{mark('uzcard', LOGO_UZCARD, '#10247A')}{mark('humo', LOGO_HUMO, '#B8973F')}</View>
          <View style={P.box}>
            <Text style={P.label}>Karta raqami</Text>
            <TextInput {...input('card')} placeholder="0000 0000 0000 0000" maxLength={19} value={card.replace(/(\d{4})(?=\d)/g, '$1 ')} onChangeText={typeCard} autoComplete="cc-number" />
            {card.length >= 4 && !brand && <Text style={{ color: '#B45309', marginTop: 6 }}>Karta turi aniqlanmadi. Raqamni tekshiring.</Text>}
            <Text style={[P.label, { marginTop: 14 }]}>Amal qilish muddati</Text>
            <TextInput ref={expRef} {...input('exp')} placeholder="OO/YY" maxLength={5} value={exp.length > 2 ? mm + '/' + yy : exp} onChangeText={typeExp} />
          </View>
          <Pressable onPress={() => setAgree(!agree)} accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={{ flexDirection: 'row', gap: 10, marginBottom: 4 }}>
            <Text style={{ fontSize: 20, color: '#1668E8' }}>{agree ? '☑' : '☐'}</Text>
            <Text style={{ flex: 1, color: '#0F172A' }}>«O‘zbekiston temir yo‘llari» ommaviy ofertasi va tashish shartlarini qabul qilaman</Text>
          </Pressable>
          {link('Shartlarni saytda o‘qish', onSite)}
          {btn('To‘lash', ready, () => { onPay({ card, mm, yy }); setCard(''); setExp(''); })}
          {link('Yopish', onClose)}
        </>}
        {stage === 'otp' && <>
          <View style={P.box}>
            <Text style={P.label}>SMS orqali kelgan kod</Text>
            {/* Bitta yashirin maydon: raqamlar kataklarga ketma-ket tushadi, o‘chirish ham ishlaydi */}
            <View>
              <View style={P.cells}>{Array.from({ length: otpLen }, (_, i) => <View key={i} style={[P.cell, i === Math.min(otp.length, otpLen - 1) && P.focus]}><Text style={P.digit}>{otp[i] || ''}</Text></View>)}</View>
              <TextInput style={P.hidden} autoFocus caretHidden keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={otpLen} value={otp} onChangeText={v => setOtp(v.replace(/\D/g, ''))} />
            </View>
          </View>
          {btn('Tasdiqlash', otp.length === otpLen, () => { onOtp(otp); setOtp(''); })}
        </>}
        {(stage === 'work' || stage === 'check') && <View style={P.box}><Text style={{ color: '#0F172A', fontSize: 16 }}>Bank sahifasi bilan ishlanmoqda. Ilovani yopmang va qayta to‘lamang.</Text></View>}
        {stage !== 'form' && link('Bank sahifasini ko‘rsatish', onSite)}
      </ScrollView>
    </View>
  );
}

export default function App() {
  useKeepAwake();
  const [update, setUpdate] = useState(0);
  // Ochilganda, ilovaga qaytganda va har 30 daqiqada tekshiriladi
  useEffect(() => {
    const check = () => findUpdate().then(b => b && setUpdate(b)).catch(() => {});
    check();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') check(); });
    const t = setInterval(check, 1800000);
    return () => { sub.remove(); clearInterval(t); };
  }, []);
  // To‘liq ekran: pastki tizim paneli yashiriladi, ilovaga qaytganda qayta qo‘llanadi
  useEffect(() => {
    const full = () => { try { if (NavBar.NavigationBar?.setHidden) NavBar.NavigationBar.setHidden(true); else NavBar.setVisibilityAsync?.('hidden')?.catch(() => {}); } catch {} StatusBar.setHidden(true); };
    full();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') full(); });
    return () => sub.remove();
  }, []);
  const webs = useRef([]);
  const shots = useRef([]);
  const who = useRef({});
  const shotAt = useRef({});
  const urls = useRef([]);
  const shown = useRef(0);
  const [view, setView] = useState(0);
  const web = { get current() { return webs.current[shown.current]; } };
  const siteOpen = useRef(false);
  siteOpen.current = site;
  const show = i => { shown.current = i; setView(i); setSite(true); };
  const [pay, setPay] = useState(null);
  const payData = useRef(null);
  const [otpLen, setOtpLen] = useState(6);
  const prices = useRef([]);
  const stage = s => setPay(p => p && { ...p, stage: s });
  const closePay = () => { payData.current = null; setPay(null); };
  const paySite = () => { const slot = payData.current?.slot || 0; closePay(); show(slot); };
  const openPay = slot => {
    const price = num(prices.current[slot]);
    if (!price) return show(slot);
    payData.current = { slot, price, started: false };
    setSite(false);
    setPay({ price, stage: 'form' });
  };
  useEffect(() => {
    const t = setInterval(() => {
      const d = payData.current;
      if (!d || !d.started) return;
      // 40 soniya siljish bo‘lmasa sahifaning o‘zi ko‘rsatiladi: tugma qayta bosilmaydi
      if (d.wait !== 'otp' && Date.now() - d.at > 40000) { paySite(); Alert.alert('To‘lov', 'Holatni sahifada tekshiring. Pul yechilgan bo‘lsa, qayta to‘lamang.'); return; }
      webs.current[d.slot]?.injectJavaScript(payScript({ price: d.price, card: d.card, mm: d.mm, yy: d.yy, sent: d.sent, otp: d.otp }));
    }, 900);
    return () => clearInterval(t);
  }, []);
  const payStep = step => {
    const d = payData.current;
    if (!d) return;
    if (step.startsWith('price:')) { const real = +step.slice(6), slot = payData.current?.slot; prices.current[slot] = real; toUi({ type: 'price', slot, price: real }); paySite(); Alert.alert('Aniq summa: ' + real.toLocaleString('ru-RU') + ' so‘m', 'Bank sahifasidagi summa boshqacha ekan. To‘lov bosilmadi. Summani tekshirib, o‘zingiz davom eting yoki qayta urinib ko‘ring.'); }
    if (step === 'sent') { d.sent = true; d.at = Date.now(); delete d.card; delete d.mm; delete d.yy; stage('check'); }
    if (step === 'site') { paySite(); Alert.alert('To‘lov', 'Bank sahifasi boshqacha ko‘rinishda. Kartani sahifaning o‘zida kiriting.'); return; }
    // Kod yuborilgach sahifa o‘tguncha maydon qayta so‘ralmaydi
    if (/^otp\d?$/.test(step) && d.wait !== 'otp' && Date.now() - (d.otpAt || 0) > 6000) { d.wait = 'otp'; delete d.otp; setOtpLen(+step.slice(3) || 6); stage('otp'); }
    if (step === 'otpsent') { delete d.otp; d.wait = ''; d.at = d.otpAt = Date.now(); stage('check'); }
    if (step === 'back' && d.sent) { paySite(); Alert.alert('To‘lov', 'Natijani saytda tekshiring.'); }
  };
  const app = useRef(null);
  // To‘lov eslatmalari: 6 daqiqa, 3 daqiqa qolganda va vaqt tugaganda
  const pays = useRef([]);
  const payRemind = async m => {
    stopRemind();
    const steps = [[6, 'To‘lov uchun 6 daqiqa qoldi!'], [9, 'To‘lov uchun 3 daqiqa qoldi!'], [12, 'To‘lov vaqti tugadi']];
    const list = steps.map(([min, text]) => ({ at: m.at + min * 60000, text: `${text} ${m.route}`, key: m.key }));
    pays.current = list;
    // Telefon bildirishnomasi oldindan rejalanadi: ilova yopilsa ham keladi
    for (const r of list) {
      const seconds = Math.round((r.at - Date.now()) / 1000);
      if (seconds < 1) continue;
      r.id = await Notifications.scheduleNotificationAsync({ content: content(r.text), trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: channel(r.text, muted) } }).catch(() => null);
      if (r.dead && r.id) Notifications.cancelScheduledNotificationAsync(r.id).catch(() => {});
    }
  };
  const stopRemind = () => {
    pays.current.forEach(r => { r.dead = true; if (r.id) Notifications.cancelScheduledNotificationAsync(r.id).catch(() => {}); });
    pays.current = [];
  };
  // Ilova ichidagi oyna va foydalanuvchi boti
  const remindTick = () => pays.current.forEach(r => {
    if (r.done || Date.now() < r.at) return;
    r.done = true;
    Vibration.vibrate(VIBRATE);
    toUi({ type: 'remind', text: r.text });
    api('/remind', { key: r.key, text: r.text }).catch(() => {});
  });
  const [site, setSite] = useState(false);
  const [manual, setManual] = useState(false);
  const manualRef = useRef(false);
  manualRef.current = manual;
  const manualWeb = useRef(null);
  const typed = useRef(null);
  const [wipe, setWipe] = useState(0); // har oshganda barcha cookie (HttpOnly ham) o‘chadi
  const gone = useRef(false); // sessiya tugagan: foydalanuvchi o‘zi kirmaguncha saytga so‘rov yuborilmaydi
  const signing = useRef(0); // foydalanuvchi kirayotgan payt: shu vaqtgacha "uzildi" deyilmaydi
  const paused = useRef([]); // kirilgach davom etadigan kuzatuvlar
  // Hamrohlar alohida oynada emas, 3 ta oynadan birida qo‘shiladi
  const syncSlot = useRef(null);
  const resume = useRef(false);
  const held = useRef([]);
  const stall = useRef(null);
  const jobErr = useRef('');
  const [tgAuth, setTgAuth] = useState(null);
  // Hamrohlar navbati: yangi yo‘lovchi ishlayotgan jarayonni uzib qo‘ymaydi
  const queue = useRef([]);
  const current = useRef([]);
  const busy = useRef(false);
  const [skin, setSkin] = useState({ night: false, bg: '#F1F6FF', accent: '#0A34A8', accent2: '#1668E8', card: '#FFFFFF' });
  const [lookup, setLookup] = useState(false);
  const [route, setRoute] = useState(null);
  const routeQ = useRef(null);
  const routeDone = (ok, list) => {
    const q = routeQ.current;
    if (!q) return;
    routeQ.current = null; setRoute(null);
    toUi({ type: 'routetrains', q, ok, list: (list || []).map(t => ({ number: t.number, brand: t.brand, type: t.type, dep: t.departureDate, arr: t.arrivalDate, way: t.timeOnWay, cars: (t.cars || []).map(c => c.type) })) });
  };
  useEffect(() => {
    if (!route) return;
    const t = setTimeout(() => routeDone(false), 45000);
    return () => clearTimeout(t);
  }, [route]);
  const finder = useRef(null);
  const query = useRef('');
  const runFind = () => query.current && finder.current?.injectJavaScript(findScript(query.current));

  const toUi = m => app.current?.injectJavaScript(`onNative(${JSON.stringify(m)}); true;`);

  const busOpen = useRef(false);
  const busWatch = useRef({ n: 0, routes: [] });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tgAuth) { setTgAuth(null); return true; }
      if (manual) { setManual(false); return true; }
      if (!site) {
        if (!busOpen.current) return false;
        app.current?.injectJavaScript('window.busBack && busBack(); true;');
        return true;
      }
      setSite(false); return true;
    });
    return () => sub.remove();
  }, [site, tgAuth, manual]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') toUi({ type: 'resume' }); });
    return () => sub.remove();
  }, []);

  // Xizmat ishlab turganda saytga har soniyada "tik" yuboradi
  const task = async () => {
    let n = 0;
    while (BackgroundService.isRunning()) {
      // Saytga tez-tez "tik" yuboriladi: fonda ham bron ekrandagidek tez ishlaydi
      webs.current.forEach(w => w?.injectJavaScript("window.__tick && window.__tick({type:'tick'}); true;"));
      if (n++ % 5 === 0) {
        app.current?.injectJavaScript('window.holdTick && holdTick(); window.busTick && busTick(); true;');
        pumpRef.current();
        probeRef.current();
        remindTick();
        bgStatus();
      }
      await new Promise(ok => setTimeout(ok, 200));
    }
  };

  const toggleBg = async () => {
    try {
      if (BackgroundService.isRunning()) { await SecureStore.setItemAsync('bg', '0'); await BackgroundService.stop(); toUi({ type: 'bg', on: false }); return; }
      await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
      await startBg();
      await SecureStore.setItemAsync('bg', '1');
      await IntentLauncher.startActivityAsync('android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', { data: 'package:uz.bilet.kuzatuv' });
    } catch (e) { Alert.alert('Fon rejimi', String(e.message || e)); }
  };
  const startBg = async () => {
      const options = {
        taskName: 'bilet', taskTitle: '🎄 ChiptaBron joy qidirmoqda 🚆', taskDesc: 'Ilovani yopib tashlamang', color: '#1668E8',
        taskIcon: { name: 'spin_icon', type: 'drawable' },
      };
      // spin_icon APK yig‘ishda yaratiladi; topilmasa oddiy ikonka bilan ishga tushadi
      await BackgroundService.start(task, options).catch(() => BackgroundService.start(task, { ...options, taskIcon: { name: 'notification_icon', type: 'drawable' } }));
      toUi({ type: 'bg', on: true });
      bgStatus();
  };
  // Bir marta yoqilgan fon rejimi ilova qayta ochilganda va unga qaytilganda o‘zi tiklanadi
  const ensureBg = async () => {
    try {
      if ((await SecureStore.getItemAsync('bg')) !== '1') return;
      if (!BackgroundService.isRunning()) await startBg();
      else toUi({ type: 'bg', on: true });
    } catch (e) { console.log('bg', e); }
  };
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') ensureBg(); });
    return () => sub.remove();
  }, []);

  const parse = e => { try { return JSON.parse(e.nativeEvent.data); } catch { return {}; } };

  // Sahifa 40 soniyada ochilmasa yoki xato bersa, qayta yuklanadi
  const loads = useRef([]);
  const loadedAt = useRef([]);
  const loadStart = i => () => { clearTimeout(loads.current[i]); loads.current[i] = setTimeout(() => webs.current[i]?.reload(), 40000); };
  const loadEnd = i => () => {
    clearTimeout(loads.current[i]); loadedAt.current[i] = Date.now();
    if (i === syncSlot.current && current.current.length) webs.current[i]?.injectJavaScript(syncScript(current.current));
  };
  const loadError = i => () => { clearTimeout(loads.current[i]); loads.current[i] = setTimeout(() => webs.current[i]?.reload(), 5000); };

  const cfgs = useRef([]);
  const fails = useRef([]);
  // Saytda xato chiqsa ekran surati admin botga yuboriladi
  const sendShot = async (slot, text, log, key) => {
    const id = slot + (key || text);
    if (!who.current.key || Date.now() - (shotAt.current[id] || 0) < 300000) return;
    if (payData.current?.slot === slot || /\/pay/i.test(urls.current[slot] || '')) return;
    shotAt.current[id] = Date.now();
    let img = '';
    try {
      webs.current[slot]?.injectJavaScript(MASK);
      await new Promise(r => setTimeout(r, 350));
      img = await captureRef(shots.current[slot], { format: 'jpg', quality: 0.6, result: 'base64' });
    } catch {}
    webs.current[slot]?.injectJavaScript(UNMASK);
    const c = cfgs.current[slot]?.cfg || {};
    fetch(SERVER + '/shot', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...who.current, text, img, log, slot: slot + 1, train: c.train, auto: !!(c.book && c.auto), route: c.route, date: c.date, cls: c.cls, n: c.n, build: VER.build }) }).catch(() => {});
  };
  const applyCfg = m => {
    webs.current[m.slot]?.injectJavaScript(`(function(){
      if (location.hostname !== 'eticket.uzrailpass.uz') return;
      var c = ${JSON.stringify(m.cfg)};
      Object.keys(c).forEach(function(k){ sessionStorage.setItem('urx_' + k, JSON.stringify(c[k])) });
      sessionStorage.setItem('urxs_pins', JSON.stringify(${JSON.stringify(m.pins || '')}));
      sessionStorage.setItem('urx_open', '1');
      sessionStorage.removeItem('urx_lastRef');
      sessionStorage.removeItem('urx_k');
      sessionStorage.setItem('urx_q', JSON.stringify(${JSON.stringify(m.q || null)}));
      var url = ${JSON.stringify(m.url || '')};
      if (url) location.href = url;
      else if (c.on) { sessionStorage.setItem('urx_search', JSON.stringify(${JSON.stringify(m.q || null)})); location.href = '/uz/home'; }
      else location.reload();
    })(); true;`);
  };

  // Telegram natijasi sayt kirishni tasdiqlaguncha kutib turadi
  const pendingTg = useRef(null);
  const commitTg = () => {
    const t = pendingTg.current;
    if (!t) return;
    pendingTg.current = null;
    SecureStore.setItemAsync('tguser', t.name).then(() => toUi({ type: 'tguser', ...t })).catch(() => {});
  };
  const tgBot = useRef('uzrailpass_bot');
  const tgData = useRef(null);
  const saveTg = u => {
    if (!u || !u.id) return;
    tgData.current = u;
    const name = /^\w{3,32}$/.test(u.username || '') ? '@' + u.username : `ID ${Number(u.id)} (username yo‘q)`;
    const photo = /^https:\/\/t\.me\/[^"'<>\s]+$/.test(u.photo_url || '') ? u.photo_url : '';
    pendingTg.current = { name, photo };
    if (okSlots.current.some(Boolean)) commitTg();
  };
  // Telegram kirishdan qaytganda natija manzilda keladi: #tgAuthResult=...
  const tgFromUrl = url => {
    const r = /^https:\/\/eticket\.uzrailpass\.uz\/.*[#?&]tgAuthResult=([\w-]+)/.exec(url);
    if (!r) return;
    try {
      const b = r[1].replace(/-/g, '+').replace(/_/g, '/');
      saveTg(JSON.parse(atob(b + '='.repeat((4 - b.length % 4) % 4))));
    } catch {}
  };

  const api = (path, body) => fetch(SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

  // Telegram orqali kirish: faqat Telegram oynasi ko‘rinadi, sayt fonda qabul qiladi
  const openTg = async () => {
    // Oldingi kirishdan biror narsa qolgan bo‘lsa, "Qo‘lda kirish"dagidek avval tozalanadi
    if (gone.current || saved.current || okSlots.current.some(Boolean)) { signOut(); await new Promise(ok => setTimeout(ok, 1500)); }
    const origin = 'https://eticket.uzrailpass.uz';
    const q = `origin=${encodeURIComponent(origin)}&return_to=${encodeURIComponent(origin + '/uz/auth/login')}&request_access=write`;
    try {
      const html = await (await fetch(`https://oauth.telegram.org/embed/${tgBot.current}?${q}`, { headers: { 'User-Agent': UA, Referer: origin + '/' } })).text();
      const id = (html.match(/TWidgetLogin\.init\(\s*['"][^'"]*['"]\s*,\s*(\d+)/) || html.match(/bot_id["'=:\s]+(\d+)/) || html.match(/data-bot-id="(\d+)"/) || html.match(/auth\?bot_id=(\d+)/) || [])[1];
      if (!id) throw new Error('bot_id');
      setTgAuth(`https://oauth.telegram.org/auth?bot_id=${id}&${q}`);
    } catch { Alert.alert('Telegram', 'Telegram orqali kirish ochilmadi. Telefon yoki pochta orqali kiring.'); }
  };
  // true: manzilni Telegram oynasi ochaveradi
  const tgStep = url => {
    if (url.startsWith('tg:')) { Linking.openURL(url).catch(() => Alert.alert('Telegram', 'Telegram ilovasi topilmadi')); return false; }
    if (!url.startsWith('https://eticket.uzrailpass.uz/')) return true;
    if (url.includes('tgAuthResult=')) {
      dropSess();
      tgFromUrl(url);
      webs.current[0]?.injectJavaScript(`(function(){var d=${JSON.stringify(tgData.current)};if(d)sessionStorage.setItem('urx_tg',JSON.stringify({t:Date.now(),n:0,u:d}));var u=${JSON.stringify(url)};if(location.href.split('#')[0]===u.split('#')[0]){location.hash=u.split('#')[1]||'';location.reload()}else location.href=u})(); true;`);
    }
    setTgAuth(null);
    okSlots.current = []; startSign();
    setTimeout(() => [1, 2].forEach(reloadSite), 8000);
    return false;
  };

  // Joriy kirish telefonning shifrlangan xotirasida turadi. Ilova yopilsa yoki internet uzilib sayt o‘zi chiqarib
  // yuborsa, o‘sha kirish tiklanadi. Sayt rad etgan (401) yoki muddati tugagan kirish ishlatilmaydi
  const saved = useRef(null);
  const deadTok = useRef('');
  const restoredAt = useRef([]);
  const keepSess = d => {
    if (!d?.token || d.token === deadTok.current || d.token === saved.current?.token) return;
    saved.current = d; restoredAt.current = [];
    SecureStore.setItemAsync('sess', JSON.stringify(d)).catch(() => {});
  };
  const dropSess = () => { saved.current = null; SecureStore.deleteItemAsync('sess').catch(() => {}); };
  useEffect(() => {
    SecureStore.getItemAsync('sess').then(raw => { if (raw && !saved.current && !gone.current) saved.current = JSON.parse(raw); }).catch(() => {});
  }, []);
  const restore = slot => {
    if (!saved.current || gone.current || manualRef.current || payData.current?.slot === slot || (siteOpen.current && shown.current === slot)) return false;
    let exp = 0;
    try { exp = JSON.parse(atob(saved.current.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp || 0; } catch {}
    if (exp * 1000 < Date.now() + 30000) { dropSess(); return false; }
    if (Date.now() - (restoredAt.current[slot] || 0) < 60000) return false;
    restoredAt.current[slot] = loadedAt.current[slot] = Date.now();
    webs.current[slot]?.injectJavaScript(`(function(){
      if (location.hostname !== 'eticket.uzrailpass.uz' || sessionStorage.getItem('token')) return;
      var d = ${JSON.stringify(saved.current)};
      Object.keys(d).forEach(function(k){ sessionStorage.setItem(k, d[k]) });
      location.href = '/uz/home';
    })(); true;`);
    return true;
  };

  const startSign = () => { gone.current = false; signing.current = Date.now() + 75000; };
  // Kuzatuvlar to‘xtaydi va kirilgach davom etishi uchun eslab qolinadi
  const halt = (js = '') => {
    gone.current = true; signing.current = 0; dropSess();
    clearInterval(loginTimer.current);
    paused.current = [0, 1, 2, 3, 4].filter(i => active.current[i] || paused.current.includes(i));
    active.current = []; okSlots.current = []; lastOk.current = 0;
    [0, 1, 2, 3, 4].forEach(i => payData.current?.slot !== i && webs.current[i]?.injectJavaScript(`(function(){
      if (location.hostname !== 'eticket.uzrailpass.uz') return;
      ${js}
      sessionStorage.setItem('urx_on', 'false');
      if (!/pay/i.test(location.pathname)) location.href = '/uz/home';
    })(); true;`));
    toUi({ type: 'state', login: false, text: '' });
  };
  // Sessiya tugadi: saqlangan login va parol bilan avtomatik qayta kiriladi
  const autoAt = useRef(0);
  const autoPending = useRef(0);
  const tries = useRef(0);
  const retryT = useRef(null);
  const stopRetry = () => { clearTimeout(retryT.current); retryT.current = null; };
  // Avtomatik kirish 3 martagacha uriniladi: 2,5 s, 30 s va 2 daqiqadan keyin
  const autoRelogin = () => {
    if (retryT.current) return true;
    if (tries.current >= 3) return false;
    const delay = [2500, 30000, 120000][tries.current++];
    autoAt.current = Date.now();
    retryT.current = setTimeout(() => { retryT.current = null; autoPending.current = Date.now(); login(); }, delay);
    return true;
  };
  const autoFail = () => {
    autoPending.current = 0; gone.current = true; signing.current = 0;
    if (!autoRelogin()) notify('Avtomatik kirish o‘tmadi. Profilda qayta kiring');
  };
  const expire = why => {
    if (gone.current || Date.now() < signing.current) return;
    if (why !== 'risk') {
      // Oxirgi urinishdan 10 daqiqa o‘tgan bo‘lsa, urinishlar qaytadan sanaladi
      if (Date.now() - autoAt.current > 600000) tries.current = 0;
      halt(CLEAR);
      SecureStore.getItemAsync('eticket').then(raw => {
        if (raw && autoRelogin()) { notify('Akkaunt sessiyasi tugadi, qayta kirilmoqda'); return; }
        const t = 'Akkaunt sessiyasi tugadi. Profilda qayta kiring, kuzatuv o‘zi davom etadi'; notify(t); toUi({ type: 'err', text: t });
      }).catch(() => {});
      return;
    }
    stopRetry();
    halt();
    const text = why === 'risk' ? 'Sayt robot tekshiruvini so‘radi, kuzatuv to‘xtatildi. Birozdan keyin Profilda “Qo‘lda kirish”ni bosing'
      : 'Akkaunt sessiyasi tugadi, kuzatuv to‘xtab turibdi. Profilda qayta kiring, kuzatuv o‘zi davom etadi';
    notify(text); toUi({ type: 'err', text });
  };
  const resumeWatch = () => {
    const list = paused.current;
    paused.current = [];
    list.forEach(i => {
      if (!cfgs.current[i]) return;
      if (i === syncSlot.current) { resume.current = true; return; }
      active.current[i] = true; applyCfg(cfgs.current[i]);
    });
  };
  const signOut = () => {
    gone.current = true; dropSess();
    stopRetry(); tries.current = 0; autoPending.current = 0;
    setWipe(n => n + 1);
    setTimeout(() => halt(CLEAR), 400);
  };
  const saveCred = async m => {
    const raw = await SecureStore.getItemAsync('eticket');
    const other = raw ? JSON.parse(raw).u !== m.u : okSlots.current.some(Boolean);
    await SecureStore.setItemAsync('eticket', JSON.stringify({ u: m.u, p: m.p }));
    if (other) { signOut(); setTimeout(() => login(), 3000); } else login();
  };

  const openManual = () => {
    typed.current = null;
    setSite(false); signOut();
    // Tozalash tugagach ochiladi: login sahifasi ochilgandan keyin hech narsa o‘chirilmaydi
    setTimeout(() => setManual(true), 1500);
  };
  const onManual = async e => {
    const m = parse(e);
    if (m.type === 'typed') typed.current = { u: m.u, p: m.p };
    if (m.type === 'notyet') Alert.alert('Hali kirilmagan', 'Saytda login va parolni yozib, kirishni yakunlang.');
    if (m.type !== 'done' || !manualRef.current) return;
    manualRef.current = false;
    const c = typed.current; typed.current = null;
    // Parol ushlanmagan bo‘lsa, eski (noto‘g‘ri bo‘lishi mumkin) parol o‘chiriladi
    if (c) await SecureStore.setItemAsync('eticket', JSON.stringify(c));
    else await SecureStore.deleteItemAsync('eticket');
    await SecureStore.deleteItemAsync('tguser');
    okSlots.current = []; startSign();
    keepSess(['token', 'user', 'userId', 'username', 'loginService'].reduce((o, k) => (m.session?.[k] == null ? o : { ...o, [k]: m.session[k] }), {}));
    const data = JSON.stringify({ s: m.session, l: m.local });
    [0, 1, 2, 3, 4].forEach(i => { loadedAt.current[i] = Date.now(); webs.current[i]?.injectJavaScript(`(function(){
      if (location.hostname !== 'eticket.uzrailpass.uz') return;
      var d = ${data};
      Object.keys(d.l).forEach(function(k){ localStorage.setItem(k, d.l[k]) });
      Object.keys(d.s).forEach(function(k){ sessionStorage.setItem(k, d.s[k]) });
      location.href = '/uz/home';
    })(); true;`); });
    setManual(false);
    toUi({ type: 'manual', u: c ? c.u : '' });
  };

  // Bepul avto-bron serverda tekshiriladi (pasport + Android ID)
  const freeSeq = useRef([]);
  const freeBody = (m, use) => ({ dev: Application.getAndroidId(), doc: m.cfg.pax?.[0]?.doc, use });

  // Botdagi "Ilovada to‘lash" tugmasi: chiptabron://pay
  useEffect(() => {
    const go = url => url?.startsWith('chiptabron://pay') && setTimeout(() => toUi({ type: 'openpay' }), 2500);
    Linking.getInitialURL().then(go);
    const sub = Linking.addEventListener('url', e => go(e.url));
    return () => sub.remove();
  }, []);
  const onUi = e => handleUi(parse(e));
  const handleUi = m => {
    if (m.a === 'apply') {
      const n = freeSeq.current[m.slot] = (freeSeq.current[m.slot] || 0) + (m.checked ? 0 : 1);
      if (m.free && !m.checked && m.cfg.on && m.cfg.book) {
        api('/free', freeBody(m)).catch(() => ({})).then(r => {
          // Tekshiruv paytida kuzatuv o‘zgargan bo‘lsa, eski buyruq tashlab yuboriladi
          if (freeSeq.current[m.slot] !== n) return;
          if (!r.ok) {
            if (r.used) toUi({ type: 'freeused' });
            toUi({ type: 'err', text: r.used ? 'Bepul avto-bron bu qurilma yoki pasportda ishlatilgan' : 'Server bilan aloqa yo‘q: bepul avto-bron o‘chirildi, kuzatuv davom etadi' });
          }
          handleUi({ ...m, checked: true, cfg: r.ok ? m.cfg : { ...m.cfg, book: false, allow: 0 } });
        });
        return;
      }
    }
    if (m.a === 'card') fetch(SERVER + '/card').then(r => r.json()).then(c => { if (c.card) toUi({ type: 'card', card: c.card, name: c.name }); }).catch(() => {});
    if (m.a === 'payapp') {
      // Ilova ochilmasa, Play Market qidiruvi ko‘rsatiladi
      const store = () => Linking.openURL('market://search?q=' + encodeURIComponent(m.name)).catch(() => {});
      if (m.pkg) Promise.resolve().then(() => IntentLauncher.openApplication(m.pkg)).catch(store); else store();
    }
    if (m.a === 'tglogin') openTg();
    if (m.a === 'manual') openManual();
    if (m.a === 'notify') api('/notify', m).catch(() => {});
    if (m.a === 'bot') api('/link', { key: m.key }).then(r => {
      toUi({ type: 'bot', linked: r.linked, err: m.open ? r.error : undefined });
      if (m.open && r.url) Linking.openURL(r.url).catch(() => {});
    }).catch(() => m.open && toUi({ type: 'bot', err: 'Server bilan aloqa yo‘q' }));
    if (m.a === 'chat') api('/chat', { key: m.key }).then(r => toUi({ type: 'chat', list: (r.list || []).map(c => c.name ? { ...c, url: `${SERVER}/chatfile?key=${m.key}&id=${c.id}` } : c) })).catch(() => {});
    if (m.a === 'ticket') tgContact().then(tg => api('/ticket', { ...m, tg }))
      .then(r => toUi({ type: 'ticket', ok: r.ok, err: r.error })).catch(() => toUi({ type: 'ticket' }));
    if (m.a === 'site') show(m.slot || 0);
    if (m.a === 'paycard') openPay(m.slot || 0);
    if (m.a === 'stoppay') stopRemind();
    if (m.a === 'payremind') { muted = !!m.mute; payRemind(m); }
    if (m.a === 'cred' || m.a === 'forget') { autoPending.current = 0; SecureStore.deleteItemAsync('tguser'); }
    if (m.a === 'cred') saveCred(m);
    if (m.a === 'forget') { SecureStore.deleteItemAsync('eticket'); signOut(); }
    if (m.a === 'relogin') login();
    if (m.a === 'bg') toggleBg();
    if (m.a === 'order' || m.a === 'status') tgContact().then(tg => fetch(SERVER + '/' + m.a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...m, tg }) }))
      .then(r => r.json()).then(r => toUi({ ...r, type: m.a, plan: m.plan })).catch(() => toUi({ type: 'ordererr' }));
    if (m.a === 'report') report(m.data || m);
    // Admin panel: holat yuboriladi, admin bergan obuna kodi qaytadi
    if (m.a === 'panel') {
      who.current = { key: m.data?.key, dev: m.data?.dev };
      const send = () => api('/sync', m.data).then(r => r.grant && toUi({ type: 'panel', grant: r.grant }));
      send().catch(() => setTimeout(() => send().catch(() => {}), 3000));
    }
    if (m.a === 'routetrains') { routeQ.current = m.q; setRoute({ q: m.q, id: Date.now() }); }
    if (m.a === 'clearchecks') { checks.current = 0; bgStatus(); }
    if (m.a === 'redeem') api('/redeem', { code: m.code, dev: m.dev }).then(r => toUi({ type: 'redeem', code: r.code, error: r.error })).catch(() => toUi({ type: 'redeem' }));
    if (m.a === 'link') Linking.openURL(m.url).catch(() => {});
    if (m.a === 'apply') {
      cfgs.current[m.slot] = m; seen.current[m.slot] = {}; fails.current[m.slot] = 0; held.current[m.slot] = 0;
      paused.current = paused.current.filter(i => i !== m.slot);
      if (gone.current && m.cfg.on) { paused.current.push(m.slot); toUi({ type: 'err', text: 'Avval Profilda akkauntga kiring, kuzatuv shundan keyin boshlanadi' }); return; }
      // Oynada hamroh qo‘shilayotgan bo‘lsa, kuzatuv u tugagach boshlanadi
      if (m.slot === syncSlot.current) resume.current = !!m.cfg.on;
      else { active.current[m.slot] = !!m.cfg.on; applyCfg(m); }
    }
    if (m.a === 'learn') { setSite(true); web.current?.injectJavaScript("window.__urxCmd && window.__urxCmd('learn'); true;"); }
    if (m.a === 'sync') { queue.current = [...queue.current.filter(o => !m.pax.some(x => x.doc === o.doc)), ...m.pax]; if (!busy.current) startSync(); }
    if (m.a === 'theme') setSkin(m);
    if (m.a === 'bus') {
      // Avtobus xabari ham poyezdniki kabi ovoz kanali, tebranish va ovozsiz rejim bilan beriladi
      if (m.op === 'notify') {
        muted = !!m.p.mute;
        notify(m.p.text);
        if (!muted) Vibration.vibrate(VIBRATE);
        toUi({ type: 'bus', id: m.id, data: true });
      } else bus(m, toUi);
    }
    if (m.a === 'busnav') busOpen.current = !!m.open;
    if (m.a === 'buswatch') { busWatch.current = { n: m.n, routes: m.routes }; bgStatus(); }
    if (m.a === 'ver') { toUi({ type: 'ver', build: VER.build, version: VER.version }); ensureBg(); }
    if (m.a === 'update') findUpdate().then(b => b ? setUpdate(b) : toUi({ type: 'update', msg: 'Sizda oxirgi versiya: ' + VER.version }))
      .catch(e => toUi({ type: 'update', msg: 'Tekshirib bo‘lmadi: ' + e.message }));
    if (m.a === 'stations') { query.current = m.q; setLookup(true); runFind(); }
    if (m.a === 'stclose') { query.current = ''; setLookup(false); }
    if (m.a === 'save') saveToPhone(m.uri, m.name);
    if (m.a === 'open') Sharing.shareAsync(m.uri, { mimeType: 'application/pdf' });
    if (m.a === 'tg') {
      muted = !!m.mute;
      // Bron xabari allaqachon ovoz bilan berilgan bo‘lsa, batafsil xabar ovozsiz keladi
      const again = m.text.startsWith('Joy band qilindi') && Date.now() - bookedAt.current < 60000;
      if (again) Notifications.scheduleNotificationAsync({ content: content(m.text), trigger: { channelId: 'ovozsiz' } }).catch(() => {});
      else notify(m.text);
      if (m.alert && !again) Vibration.vibrate(VIBRATE);
    }
  };

  // Parol faqat shu telefonda, shifrlangan xotirada saqlanadi
  const loginTimer = useRef(null);
  // "Kirish" bosilganda yoki sessiya tugaganda bir marta ishlaydi
  const login = async () => {
    const slot = [0, 1, 2, 3, 4].find(i => i !== syncSlot.current && payData.current?.slot !== i);
    const raw = await SecureStore.getItemAsync('eticket');
    if (manualRef.current || slot === undefined || !raw) return;
    const { u, p } = JSON.parse(raw);
    startSign();
    // Sahifa hali yuklanmagan bo‘lsa, kirish boshlanguncha har 2 soniyada qayta yuboriladi
    clearInterval(loginTimer.current);
    let k = 0;
    const send = () => {
      if (++k > 20) {
        clearInterval(loginTimer.current); gone.current = true;
        toUi({ type: 'auth', result: 'noform' });
        if (autoPending.current) autoFail();
        return;
      }
      webs.current[slot]?.injectJavaScript(`(function(){
        if (location.hostname !== 'eticket.uzrailpass.uz' || !window.__urxLogin) return;
        var ready = document.querySelector('input[type=password], a.login-link') || location.pathname.indexOf('/auth') >= 0;
        if (!ready && ${k} < 4) return;
        if (!ready && ${k} === 4) { location.href = '/uz/auth/login'; return; }
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'loginstart' }));
        window.__urxLogin(${JSON.stringify(u)}, ${JSON.stringify(p)});
      })(); true;`);
    };
    send();
    loginTimer.current = setInterval(send, 2000);
  };

  // Bitta kuzatuv o‘z oralig‘ida kutmasdan tekshiradi; bir nechtasi 5 soniya farq bilan navbatlashadi
  const active = useRef([]);
  const went = useRef([]);
  const lastGo = useRef(0);
  const pump = () => {
    const on = [0, 1, 2, 3, 4].filter(i => active.current[i]);
    if (on.length === 1) { webs.current[on[0]]?.injectJavaScript('window.__urxSolo = true; true;'); return; }
    const now = Date.now();
    if (!on.length || now - lastGo.current < 2000) return;
    const due = on.filter(i => now - (went.current[i] || 0) >= (+cfgs.current[i]?.cfg?.ref || 15) * 1000)
      .sort((x, y) => (went.current[x] || 0) - (went.current[y] || 0));
    if (!due.length) return;
    lastGo.current = went.current[due[0]] = now;
    webs.current[due[0]]?.injectJavaScript('window.__urxSolo = false; window.__urxGo = Date.now(); true;');
  };
  const pumpRef = useRef(pump);
  pumpRef.current = pump;
  // Sessiya tugaganini ilova ochilishini kutmasdan bilish uchun: har 10 daqiqada bo‘sh oynada
  // kabinet sahifasi ochiladi. Sessiya tugagan bo‘lsa, sayt kirish formasini chiqaradi
  const probeAt = useRef(0);
  const probe = () => {
    if (gone.current || !lastOk.current || manualRef.current || payData.current || Date.now() < signing.current) return;
    if (Date.now() - probeAt.current < 600000) return;
    const slot = [4, 3, 2, 1, 0].find(i => !active.current[i] && i !== syncSlot.current && !(siteOpen.current && shown.current === i));
    if (slot === undefined) return;
    probeAt.current = Date.now();
    loadedAt.current[slot] = Date.now(); retry.current[slot] = false;
    webs.current[slot]?.injectJavaScript(`if (location.hostname === 'eticket.uzrailpass.uz' && !/pay/i.test(location.pathname)) location.href = '/uz/cabinet/passengers'; true;`);
    setTimeout(() => {
      if (slot === syncSlot.current) return;
      webs.current[slot]?.injectJavaScript(`if (location.pathname.indexOf('/cabinet/passengers') >= 0) location.href = '/uz/home'; true;`);
    }, 25000);
  };
  const probeRef = useRef(probe);
  probeRef.current = probe;
  useEffect(() => {
    const t = setInterval(() => { pumpRef.current(); probeRef.current(); remindTick(); }, 500);
    return () => clearInterval(t);
  }, []);

  // Kuzatuv buyrug‘i sahifa yuklanmasdan yuborilib yo‘qolgan bo‘lsa, qayta yuboriladi
  useEffect(() => {
    const t = setInterval(() => [0, 1, 2, 3, 4].forEach(i => {
      if (!active.current[i] || i === syncSlot.current || payData.current?.slot === i) return;
      webs.current[i]?.injectJavaScript(`(function(){
        if (window.__urx && sessionStorage.getItem('urx_on') !== 'true' && sessionStorage.getItem('urx_paying') !== '1') window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'lost' }));
      })(); true;`);
    }), 10000);
    return () => clearInterval(t);
  }, []);

  // Eski versiya saqlab qolgan Telegram ruxsati o‘chiriladi
  useEffect(() => { SecureStore.deleteItemAsync('tgauth').catch(() => {}); }, []);

  // PDF telefondagi tanlangan papkaga saqlanadi (papka bir marta so‘raladi)
  const saveToPhone = async (uri, name) => {
    const saf = FS.StorageAccessFramework;
    try {
      const data = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 });
      const write = async dir => {
        const file = await saf.createFileAsync(dir, name.replace(/\.pdf$/, ''), 'application/pdf');
        await FS.writeAsStringAsync(file, data, { encoding: FS.EncodingType.Base64 });
      };
      const old = await SecureStore.getItemAsync('pdfdir');
      try {
        if (!old) throw new Error('papka yo‘q');
        await write(old);
      } catch {
        const p = await saf.requestDirectoryPermissionsAsync();
        if (!p.granted) return;
        await write(p.directoryUri);
        await SecureStore.setItemAsync('pdfdir', p.directoryUri);
      }
      Alert.alert('Saqlandi', 'Chipta PDF telefonga yuklandi.');
    } catch (e) { Alert.alert('PDF saqlanmadi', String(e.message || e)); }
  };

  const savePdf = async data => {
    const uri = FS.documentDirectory + 'chipta-' + Date.now() + '.pdf';
    await FS.writeAsStringAsync(uri, data, { encoding: FS.EncodingType.Base64 });
    toUi({ type: 'pdf', uri }); notify('Chipta PDF Chiptalar bo‘limiga saqlandi');
    report({ pdf: data });
  };

  // To‘lov kutayotgan oyna olinmaydi. Avval: kirilgan va bo‘sh oyna
  const pickSlot = () => {
    const free = [0, 1, 2, 3, 4].filter(i => payData.current?.slot !== i && Date.now() - (held.current[i] || 0) > 720000);
    const ok = i => okSlots.current[i], idle = i => !active.current[i];
    return free.find(i => ok(i) && idle(i)) ?? free.find(ok) ?? free.find(idle) ?? free[0];
  };
  const openPassengers = () => webs.current[syncSlot.current]?.injectJavaScript(`(function(){
    if (location.hostname !== 'eticket.uzrailpass.uz') return;
    sessionStorage.setItem('urx_on', 'false');
    Object.keys(sessionStorage).forEach(function(k){ if (k === 'urx_search' || k === 'urx_reauth' || k.indexOf('urx_try_') === 0) sessionStorage.removeItem(k) });
    location.href = ${JSON.stringify(PASSENGERS)};
  })(); true;`);

  // 2 daqiqa javob bo‘lmasa to‘xtatiladi, oyna band bo‘lib qolmaydi
  const watchStall = () => { clearTimeout(stall.current); stall.current = setTimeout(() => failSync('Hamrohlar sahifasi javob bermadi. Internetni tekshirib, qayta urinib ko‘ring.'), 120000); };
  const startSync = () => {
    if (!queue.current.length) return;
    busy.current = true; jobErr.current = '';
    current.current = queue.current.splice(0);
    if (syncSlot.current === null) {
      const slot = pickSlot();
      if (slot === undefined) return failSync('Uchala oyna ham to‘lov kutmoqda. To‘lovdan keyin qayta urinib ko‘ring.');
      syncSlot.current = slot;
      resume.current = !!active.current[slot];
      active.current[slot] = false;
      clearInterval(loginTimer.current);
    }
    watchStall();
    openPassengers();
  };

  const endSync = () => {
    busy.current = false; clearTimeout(stall.current);
    if (queue.current.length) return startSync();
    const slot = syncSlot.current;
    syncSlot.current = null;
    if (slot === null) return;
    // Oyna o‘z ishiga qaytadi
    if (resume.current && cfgs.current[slot]) { active.current[slot] = true; applyCfg(cfgs.current[slot]); }
    else webs.current[slot]?.injectJavaScript("location.href = '/uz/home'; true;");
  };

  const failSync = msg => {
    current.current.forEach(p => toUi({ type: 'sync', doc: p.doc, ok: false, msg }));
    queue.current.forEach(p => toUi({ type: 'sync', doc: p.doc, ok: false, msg }));
    current.current = []; queue.current = [];
    Alert.alert('Hamrohlarim bo‘limiga qo‘shilmadi', msg);
    endSync();
  };

  const onSync = e => {
    const m = parse(e);
    if (m.type === 'sync') { watchStall(); toUi(m); current.current = current.current.filter(p => p.doc !== m.doc); if (!m.ok) jobErr.current = m.msg; }
    if (m.type === 'syncauth') {
      failSync('Akkaunt uzilgan. Profil bo‘limida qayta kiring, so‘ng yo‘lovchini yana qo‘shing.');
      return expire();
    }
    if (m.type !== 'syncdone') return;
    clearTimeout(stall.current);
    if (!jobErr.current) return endSync();
    Alert.alert('Hamrohlarim bo‘limiga qo‘shilmadi', jobErr.current, [{ text: 'Yopish', onPress: endSync }]);
  };

  const okSlots = useRef([]);
  const lastOk = useRef(0); // oxirgi tasdiqlangan ulanish vaqti
  const bookedAt = useRef(0);
  const relogAt = useRef([]);
  const retry = useRef([]);
  // To‘lov sahifasi yangilanmaydi
  const reloadSite = i => payData.current?.slot !== i && webs.current[i]?.injectJavaScript("if (!/pay/i.test(location.pathname)) location.reload(); true;");

  const checks = useRef(0);
  // Fondagi bildirishnomada jonli holat: kuzatuv faol bo‘lsa ikonka aylanadi
  const bgStatus = () => {
    if (!BackgroundService.isRunning()) return;
    const n = active.current.filter(Boolean).length + busWatch.current.n;
    const routes = [...new Set([...[0, 1, 2, 3, 4].filter(i => active.current[i]).map(i => cfgs.current[i]?.cfg?.route), ...busWatch.current.routes].filter(Boolean))].join(' · ');
    const update = name => BackgroundService.updateNotification({
      taskTitle: n ? `${n} ta faol kuzatuv` : '⏸ Faol kuzatuv yo‘q',
      taskDesc: routes || 'Kuzatuv yoqilmagan',
      taskIcon: { name, type: 'drawable' },
      progressBar: undefined,
    });
    update(n ? 'spin_icon' : 'notification_icon').catch(() => update('notification_icon').catch(() => {}));
  };

  const seen = useRef([]);
  const quiet = useRef([]);
  const onSite = slot => e => {
    const m = { ...parse(e), slot };
    if (m.type === 'trains') {
      const cfg = cfgs.current[slot]?.cfg;
      if (!active.current[slot] || !cfg) return;
      const found = findSeats(m.list, cfg);
      const { fresh, next } = newSeats(found, seen.current[slot] || {});
      seen.current[slot] = next;
      if (fresh.length) {
        notify(seatText(fresh, cfg.route));
        if (!muted) Vibration.vibrate(VIBRATE);
        if (!(cfg.book && cfg.auto)) sendShot(slot, 'Xabar berildi, bron qilinmadi: ' + (!cfg.book ? 'avto-bron o‘chiq (limit yoki sozlama)' : '“Topilsa o‘zi kirsin” o‘chiq'), [seatText(fresh)], 'noauto');
      } else {
        const why = found.length ? 'Joy bor, lekin soni oshmagan: xabar avval berilgan' : explain(m.list, cfg);
        // Sabab o‘zgarsa darhol, o‘zgarmasa 30 daqiqada bir marta yuboriladi
        const sig = why.replace(/\d+ ta joy/g, 'joy');
        const last = quiet.current[slot];
        if (!last || last.sig !== sig || Date.now() - last.at > 1800000) {
          quiet.current[slot] = { sig, at: Date.now() };
          sendShot(slot, 'Xabar berilmadi', [why.slice(0, 1500)], 'quiet' + Date.now());
        }
      }
      return;
    }
    if (m.type === 'sess') { if (!gone.current) keepSess(m.d); return; }
    if (m.type === 'dead') { deadTok.current = m.t; if (saved.current?.token === m.t) dropSess(); return; }
    if (slot === syncSlot.current) {
      if (['sync', 'syncauth', 'syncdone'].includes(m.type)) return onSync(e);
      if (['state', 'needlogin', 'search', 'auth'].includes(m.type)) return;
    }
    // Foydalanuvchi ochiq turgan sayt oynasining o‘zida kirgan bo‘lsa ham qabul qilinadi
    if (gone.current && m.login && siteOpen.current && shown.current === slot) startSign();
    if (gone.current && (m.type === 'state' || m.type === 'needlogin')) {
      if (m.type === 'state') toUi({ ...m, login: false });
      return;
    }
    if (m.type === 'state' && !m.login && restore(slot)) return;
    if (m.type === 'state' || m.type === 'needlogin') {
      if (m.login) {
        lastOk.current = Date.now(); stopRetry();
        const first = !okSlots.current.some(Boolean);
        okSlots.current[slot] = true; retry.current[slot] = false;
        commitTg();
        const back = paused.current;
        if (back.length) resumeWatch();
        if (first) [0, 1, 2, 3, 4].forEach(i => i !== slot && !back.includes(i) && !okSlots.current[i] && reloadSite(i));
      } else {
        if (m.why === 'risk') return expire('risk');
        // Sahifa endigina ochilgan bo‘lsa, sessiya tiklanishini kutamiz
        if (Date.now() - (loadedAt.current[slot] || 0) < 8000) return;
        if (siteOpen.current && shown.current === slot) return;
        // Ulangan akkaunt faqat sessiya yopilgani aniq bo‘lsa (kirish formasi yoki takroriy 401) uzilgan hisoblanadi
        if (m.type === 'state' && lastOk.current) { toUi({ ...m, login: true }); return; }
        okSlots.current[slot] = false;
        // Boshqa oynada akkaunt ulangan: bu oyna eskirgan, bir marta yangilanadi
        if (okSlots.current.some(Boolean) && !retry.current[slot]) { retry.current[slot] = true; reloadSite(slot); return; }
        okSlots.current = [];
        if (m.type === 'needlogin') { expire(); return; }
        // Ilova ochilganda saqlangan akkaunt uzilgan bo‘lsa, kuzatuv bekorga ishlamaydi
        if (active.current.some(Boolean)) Promise.all([SecureStore.getItemAsync('eticket'), tgContact()]).then(a => a.some(Boolean) && !okSlots.current.some(Boolean) && expire()).catch(() => {});
      }
    }
    // To‘lov oynasi chiqishi bilan bron xabari beriladi (ilova fonda bo‘lsa ham)
    if (m.type === 'booked') {
      bookedAt.current = Date.now();
      const c = cfgs.current[slot];
      if (c?.free && c.cfg.book) api('/free', freeBody(c, true)).catch(() => setTimeout(() => api('/free', freeBody(c, true)).catch(() => {}), 5000));
      const info = c?.cfg || {};
      sendShot(slot, `Bron qilindi${m.secs ? ' (' + m.secs + ' s)' : ''}`, m.log, 'booked' + Date.now());
      notify(`Joy band qilindi!${info.route ? ` ${info.route}: ${m.n || info.n} ta joy (${info.n} yo‘lovchi).` : ''}${m.secs ? ' ⚡ ' + m.secs + ' soniyada.' : ''} ${m.direct ? 'Saytdagi buyurtmalardan to‘lang' : 'To‘lov oynasi ochildi'}`);
      if (!muted) Vibration.vibrate(VIBRATE);
    }
    if (m.type === 'paystep' && payData.current?.slot === slot) payStep(m.step);
    if (m.type === 'pay') prices.current[slot] = m.info?.price;
    if (m.type === 'loginstart') clearInterval(loginTimer.current);
    if (m.type === 'tgbot' && /^\w{3,32}$/.test(m.name)) tgBot.current = m.name;
    if (m.type === 'tguser') saveTg(m.user);
    if (m.type === 'siteuser') toUi(m);
    if (m.type === 'auth') {
      if (manualRef.current) return;
      toUi(m);
      const auto = autoPending.current;
      autoPending.current = 0;
      if (m.result === 'ok') {
        stopRetry();
        if (auto && Date.now() - auto < 180000) { toUi({ type: 'autologin', at: Date.now() }); notify('Akkauntga qayta kirildi, kuzatuv davom etyapti'); }
      } else {
        clearInterval(loginTimer.current); gone.current = true; signing.current = 0;
        // Faqat avtomatik urinish takrorlanadi; qo‘lda bosilgani takrorlanmaydi
        if (auto) autoFail();
      }
      if (m.result === 'ok') {
        lastOk.current = Date.now();
        webs.current.forEach((w, i) => i !== slot && w?.injectJavaScript("document.querySelector('form.login__form') && location.reload(); true;"));
        if (active.current[slot] && cfgs.current[slot]) applyCfg(cfgs.current[slot]);
      }
    }
    if (m.type === 'lost') { if (active.current[slot] && cfgs.current[slot]) applyCfg(cfgs.current[slot]); return; }
    if (m.type === 'search') {
      if (m.ok) fails.current[slot] = 0;
      else {
        fails.current[slot] = (fails.current[slot] || 0) + 1;
        if (fails.current[slot] < 4) setTimeout(() => active.current[slot] && applyCfg(cfgs.current[slot]), 3000);
        else { notify('Qidiruv bajarilmadi. Internet va akkauntni tekshiring'); sendShot(slot, 'Xabar berilmadi: saytda qidiruv 4 marta bajarilmadi (stansiya, sana tanlash yoki “Izlash” bosqichi)'); }
      }
    }
    if (m.type === 'check' && m.phase !== 'start') { checks.current++; bgStatus(); }
    if (m.type === 'why') { toUi(m); sendShot(slot, m.text, m.log); }
    if (m.type === 'shot') sendShot(slot, m.text);
    if (m.type === 'needlogin' && Date.now() - (relogAt.current[slot] || 0) > 60000) { relogAt.current[slot] = Date.now(); toUi({ type: 'relog' }); }
    if (m.type === 'pdf') savePdf(m.data);
    else if (m.type === 'options') setSite(false);
    else if (['watch', 'tg', 'pay', 'paycancel', 'state', 'current', 'check', 'unpaid'].includes(m.type)) toUi(m.type === 'state' ? { ...m, login: m.login || okSlots.current.some(Boolean) } : m);
    if (m.type === 'pay') { held.current[slot] = Date.now(); active.current[slot] = false; setSite(false); }
    if (m.type === 'paycancel') { held.current[slot] = 0; setSite(false); }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={[]} style={{ flex: 1, backgroundColor: skin.bg }}>
        <StatusBar hidden barStyle={skin.night ? 'light-content' : 'dark-content'} backgroundColor={skin.bg} />
        <View style={{ flex: 1 }}>
          {[0, 1, 2, 3, 4].map(i => <View key={i} collapsable={false} ref={v => { shots.current[i] = v; }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: view === i ? 1 : 0 }}>
            <WebView ref={w => { webs.current[i] = w; }} source={{ uri: SITE }} userAgent={UA} javaScriptEnabled thirdPartyCookiesEnabled injectedJavaScript={INJECT} onMessage={onSite(i)} onLoadStart={loadStart(i)} onLoad={loadEnd(i)} onError={loadError(i)}
              domStorageEnabled sharedCookiesEnabled setSupportMultipleWindows={false} scalesPageToFit setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100}
              onNavigationStateChange={n => { urls.current[i] = n.url; tgFromUrl(n.url); if (n.url.includes('trains-page')) toUi({ type: 'url', url: n.url, slot: i }); }} />
          </View>)}
          {wipe > 0 && <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}><WebView key={wipe} incognito source={{ html: '<p></p>' }} /></View>}
          {lookup && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 0 }}>
            <WebView ref={finder} source={{ uri: SITE }} userAgent={UA} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled scalesPageToFit setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100}
              injectedJavaScript={COOKIE + "var m=document.querySelector('meta[name=viewport]');if(m)m.content='width=1100';true;"} onLoadEnd={runFind}
              onMessage={e => { const m = parse(e); if (m.type === 'stations') toUi(m); }} />
          </View>}
          {route && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 0 }}>
            <WebView key={route.id} source={{ uri: SITE }} userAgent={UA} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled scalesPageToFit setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100}
              injectedJavaScript={`if (location.hostname === 'eticket.uzrailpass.uz' && !sessionStorage.getItem('urx_route')) { sessionStorage.setItem('urx_route', '1'); sessionStorage.setItem('urx_search', ${JSON.stringify(JSON.stringify(route.q))}); }\n` + INJECT}
              onMessage={e => { const m = parse(e); if (m.type === 'trains') routeDone(true, m.list); if (m.type === 'search' && !m.ok) routeDone(false); }} />
          </View>}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 2, display: site ? 'none' : 'flex' }}>
            <WebView ref={app} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} overScrollMode="never" bounces={false} setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100} source={{ html: ui, baseUrl: 'https://app.local/' }} onMessage={onUi} domStorageEnabled />
          </View>
          {pay && <PaySheet price={pay.price} stage={pay.stage} otpLen={otpLen} onSite={paySite} onClose={closePay}
            onPay={c => { Object.assign(payData.current, c, { started: true, at: Date.now() }); stage('work'); }}
            onOtp={otp => { Object.assign(payData.current, { otp, wait: '', at: Date.now() }); stage('work'); }} />}
          {!!update && <UpdateScreen build={update} skin={skin} onClose={() => setUpdate(0)} />}
          {manual && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 2, backgroundColor: '#fff' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 16, backgroundColor: skin.accent }}>
              <Pressable onPress={() => setManual(false)}><Text style={{ color: '#fff', fontWeight: '700' }}>← Yopish</Text></Pressable>
              <Pressable onPress={() => Linking.openURL('https://eticket.uzrailpass.uz/uz/home').catch(() => {})}><Text style={{ color: '#fff' }}>Brauzerda ochish</Text></Pressable>
              <Pressable onPress={() => manualWeb.current?.injectJavaScript('window.__check && window.__check(true); true;')}><Text style={{ color: '#fff', fontWeight: '700' }}>✓ Kirdim</Text></Pressable>
            </View>
            <Text style={{ paddingHorizontal: 16, paddingVertical: 6, fontSize: 12, color: '#475569' }}>Qayta ulanish uchun login va parol faqat shu telefonda shifrlab saqlanadi.</Text>
            <WebView ref={manualWeb} source={{ uri: 'https://eticket.uzrailpass.uz/uz/auth/login' }} userAgent={UA} javaScriptEnabled domStorageEnabled thirdPartyCookiesEnabled sharedCookiesEnabled setSupportMultipleWindows={false}
              setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100} originWhitelist={['https://*', 'tg://*']}
              onShouldStartLoadWithRequest={r => { if (!r.url.startsWith('tg:')) return true; Linking.openURL(r.url).catch(() => {}); return false; }}
              injectedJavaScript={MANUAL} onMessage={onManual} />
          </View>}
          {tgAuth && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 3, backgroundColor: '#fff' }}>
            <Pressable onPress={() => setTgAuth(null)} style={{ padding: 16, backgroundColor: '#229ED9' }}><Text style={{ color: '#fff', fontWeight: '700' }}>← Yopish</Text></Pressable>
            <WebView setBuiltInZoomControls={false} setDisplayZoomControls={false} textZoom={100} source={{ uri: tgAuth }} userAgent={UA} javaScriptEnabled domStorageEnabled thirdPartyCookiesEnabled sharedCookiesEnabled setSupportMultipleWindows={false}
              originWhitelist={['https://*', 'tg://*']} onShouldStartLoadWithRequest={r => tgStep(r.url)}
              onNavigationStateChange={n => { if (n.url.includes('tgAuthResult=')) tgStep(n.url); }} />
          </View>}
        </View>
        {site && <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 16, backgroundColor: skin.accent }}>
          <Pressable onPress={() => setSite(false)}><Text style={{ color: '#fff', fontWeight: '700' }}>← Ilovaga qaytish</Text></Pressable>
          <Pressable onPress={() => web.current?.reload()}><Text style={{ color: '#fff' }}>Yangilash</Text></Pressable>
        </View>}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
