import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, Vibration, Alert, PermissionsAndroid, BackHandler, StatusBar, Linking, AppState } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useKeepAwake } from 'expo-keep-awake';
import * as IntentLauncher from 'expo-intent-launcher';
import BackgroundService from 'react-native-background-actions';
import * as Notifications from 'expo-notifications';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import code from './code';
import ui from './uihtml';
import VER from './ver';

// GitHub Releases'dagi oxirgi versiyani tekshiradi; yangisi boʻlsa tepada lenta chiqadi
const RELEASE = `https://github.com/${VER.repo}/releases/latest/download/`;
async function newBuild() {
  try {
    const v = await (await fetch(RELEASE + 'version.json?t=' + Date.now())).json();
    return v.build > VER.build ? v.build : 0;
  } catch { return 0; /* internet yoʻq yoki hali release yoʻq */ }
}

function UpdateBar() {
  const [build, setBuild] = useState(0);
  const [percent, setPercent] = useState(null);
  const [hidden, setHidden] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    const check = () => newBuild().then(b => { if (b) setBuild(b); });
    check();
    // Ilovaga qaytilganda ham tekshiriladi
    const sub = AppState.addEventListener('change', s => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []);
  const install = async () => {
    if (busy.current) return;
    busy.current = true; setPercent(0);
    try {
      const job = FS.createDownloadResumable(RELEASE + 'ChiptaBron.apk', FS.cacheDirectory + 'update-' + build + '.apk', {}, p => {
        if (p.totalBytesExpectedToWrite > 0) setPercent(Math.floor(p.totalBytesWritten * 100 / p.totalBytesExpectedToWrite));
      });
      const { uri, status } = await job.downloadAsync();
      if (status !== 200) throw new Error('HTTP ' + status);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: await FS.getContentUriAsync(uri), flags: 1, type: 'application/vnd.android.package-archive' });
    } catch (e) { Alert.alert('Yangilanmadi', String(e.message || e)); }
    busy.current = false; setPercent(null);
  };
  if (!build || hidden) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginVertical: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 18, backgroundColor: '#2457F5', elevation: 4 }}>
      <Text style={{ fontSize: 22 }}>🚀</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Yangilanish!</Text>
        <Text style={{ color: '#DCE4FF', fontSize: 12 }}>{percent === null ? 'Yangi versiyani oʻrnating' : `Yuklanmoqda… ${percent}%`}</Text>
      </View>
      {percent === null && <Pressable onPress={install} style={{ backgroundColor: '#FFC531', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 }}><Text style={{ color: '#141B3C', fontWeight: '800', fontSize: 13 }}>Oʻrnatish</Text></Pressable>}
      {percent === null && <Pressable onPress={() => setHidden(true)} hitSlop={10} accessibilityLabel="Yopish"><Text style={{ color: '#fff', fontSize: 16 }}>✕</Text></Pressable>}
    </View>
  );
}

// Server manzilini yozing. Bot tokeni faqat serverda turadi.
const SERVER = 'https://chipta.fifaakksavdo.workers.dev';
const VIB = { ring: [0,700,300,700], siren: [0,1200,200,1200,200,1200], fast: [0,250,100,250,100,250,100,250], melody: [0,200,100,200,100,600] };
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
const notify = body => Notifications.scheduleNotificationAsync({ content: { title: 'Bilet', body }, trigger: null }).catch(() => {});
// Telegram orqali kirgan foydalanuvchi: admin bog'lanishi uchun xabarlarga qo'shiladi
const tgContact = () => SecureStore.getItemAsync('tguser').catch(() => null);
const report = async m => fetch(SERVER + '/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...m, tg: await tgContact() }) }).catch(() => {});
const SITE = 'https://eticket.uzrailpass.uz/uz/home';
// Sayt WebView'ni bloklamasligi uchun oddiy Chrome sifatida koʻrinadi
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

// Extension'dagi chrome.* funksiyalarining ilovadagi oʻrnini bosuvchi qism
const INJECT = `(function(){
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
new Function('chrome', ${JSON.stringify(code)})(chrome);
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
  return out || live;
};
// Javobsiz qolgan soʻrov: sahifa yangilanadi. 401: eskirgan sessiya tozalanib, qayta kiriladi
var pend = [];
var once = function(k){ if (Date.now() - (+sessionStorage.getItem(k) || 0) < 60000) return false; sessionStorage.setItem(k, Date.now()); return true };
var pathOf = function(u){ try { return new URL(u, location.href).pathname.toLowerCase() } catch (e) { return '' } };
var track = function(method, url){ var path = pathOf(url), r = { t: Date.now(), keep: String(method || 'GET').toUpperCase() !== 'GET' && /pay|order|book|reserv|card|auth|login|passenger/.test(path), path: path }; pend.push(r); return r };
var finish = function(r, status){
  var i = pend.indexOf(r); if (i >= 0) pend.splice(i, 1);
  if (status !== 401 || /auth|login/.test(r.path)) return;
  var keys = [];
  [localStorage, sessionStorage].forEach(function(s){ Object.keys(s).forEach(function(k){ if (k.indexOf('urx') !== 0 && String(s.getItem(k)).indexOf('eyJ') >= 0) keys.push([s, k]) }) });
  if (keys.length && once('urx_expired')) { keys.forEach(function(x){ x[0].removeItem(x[1]) }); location.reload() }
};
var XP = XMLHttpRequest.prototype, xopen = XP.open, xsend = XP.send;
XP.open = function(m, u){ this.__m = m; this.__u = String(u); return xopen.apply(this, arguments) };
XP.send = function(){ var x = this, r = track(x.__m, x.__u); x.addEventListener('loadend', function(){ finish(r, x.status) }); return xsend.apply(this, arguments) };
var ofetch = window.fetch;
window.fetch = function(a, o){
  var r = track((o && o.method) || (a && a.method), (a && a.url) || String(a));
  return ofetch.apply(this, arguments).then(function(res){ finish(r, res.status); return res }, function(err){ finish(r, 0); throw err });
};
setInterval(function(){
  if (window.__logging || /pay/i.test(location.pathname) || document.querySelector('input[autocomplete^=cc-]')) return;
  var stuck = pend.some(function(r){ return !r.keep && Date.now() - r.t > 15000 });
  if (stuck && once('urx_stuck')) location.reload();
}, 2000);
window.__urxLogin = function(u, p){
  if (window.__logging) return; window.__logging = true;
  var n = 0, sent = false;
  var vis = function(e){ return e.offsetWidth > 0 && !e.closest('#urx') };
  var set = function(el, v){ el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); ['input','change','blur'].forEach(function(t){ el.dispatchEvent(new Event(t, { bubbles: true })) }) };
  var done = function(r){ clearInterval(iv); window.__logging = false; window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'auth', result: r })) };
  var iv = setInterval(function(){
    var form = document.querySelector('form.login__form');
    if (!sent && !form && n > 3 && urxIn()) return done('ok');
    if (++n > 30) return done(sent ? 'fail' : urxIn() ? 'ok' : 'noform');
    if (sent) { if (!form) done('ok'); return }
    if (!form) { var a = document.querySelector('a.login-link'); if (a && n % 6 === 1) a.click(); return }
    var mail = u.indexOf('@') > 0;
    var tab = Array.from(document.querySelectorAll('.tab__item')).filter(function(e){ return e.textContent.trim().toUpperCase() === (mail ? 'POCHTA' : 'TELEFON') })[0];
    if (tab && !tab.classList.contains('active')) { tab.click(); return }
    var box = form, pw = form.querySelector('input[formcontrolname=password]');
    var user = mail ? form.querySelector('input:not([type=password])') : form.querySelector('input[formcontrolname=phone]');
    if (!user || !pw) return;
    var digits = u.split('').filter(function(c){ return c >= '0' && c <= '9' }).join('');
    set(user, mail ? u : digits.slice(-9)); set(pw, p);
    setTimeout(function(){ var s = Array.from(box.querySelectorAll('button')).filter(function(e){ return vis(e) && !e.disabled && (e.type === 'submit' || /kirish|войти/i.test(e.textContent)) })[0]; if (s) s.click() }, 500);
    sent = true; n = 15;
  }, 1000);
};
var search = function(q){
  var step = 0, n = 0, t = 0;
  var all = function(s){ return Array.from(document.querySelectorAll(s)).filter(function(e){ return e.offsetWidth > 0 && !e.closest('#urx') }) };
  var low = function(s){ return String(s || '').toLowerCase().replace(/['ʻʼ‘’]/g, '').trim() };
  var set = function(el, v){ el.focus(); el.click(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); ['input','change'].forEach(function(x){ el.dispatchEvent(new Event(x, { bubbles: true })) }) };
  var field = function(words, i){ var a = all('input'); return a.filter(function(e){ var k = low(e.placeholder + ' ' + e.getAttribute('formcontrolname') + ' ' + ((e.closest('label,.form-group,mat-form-field') || {}).textContent || '')); return words.some(function(w){ return k.indexOf(w) >= 0 }) })[0] || a[i] };
  var option = function(v){ var a = all('.ng-option,[role=option],mat-option,li').filter(function(e){ return low(e.textContent).indexOf(low(v)) === 0 }); a.sort(function(x, y){ return x.textContent.length - y.textContent.length }); return a[0] };
  var d = q.date.split('-'), M = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'];
  var end = function(ok){ clearInterval(iv); sessionStorage.removeItem('urx_search'); window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'search', ok: ok })) };
  // Roʻyxatda koʻrinmagan bekat: saytning qidiruv maydoniga 3 ta harf yoziladi
  var typed = -1;
  var iv = setInterval(function(){
    if (window.__logging || location.href.indexOf('/auth/') >= 0) { step = 0; n = 0; return }
    if (location.href.indexOf('trains-page') >= 0) return end(true);
    if (++n > 60) return end(false);
    var st = all('button.search-field--station'), val = function(el){ return low(((el || {}).querySelector ? el.querySelector('.search-field__value') : {textContent:''}).textContent) };
    if (step === 0 || step === 2) { var k = step / 2; if (st[k]) { if (val(st[k]).indexOf(low(k ? q.to : q.from)) === 0) step += 2; else { st[k].click(); step++; t = n } } }
    else if (step === 1 || step === 3) {
      var name = low(step === 1 ? q.from : q.to);
      var o = all('.station-list__item').filter(function(e){ return low(e.textContent) === name })[0];
      if (o) { o.click(); step++; t = n }
      else if (typed !== step && n - t > 2) { var box = all('input').filter(function(e){ return e.type !== 'hidden' && e.type !== 'date' }).pop(); if (box) set(box, (step === 1 ? q.from : q.to).slice(0, 3)); typed = step }
      else if (n - t > 8) { step--; typed = -1 }
    }
    else if (step === 4) { var db = all('button.search-field--date')[0]; if (db) { db.click(); step = 5; t = n } }
    else if (step === 5) {
      var cal = all('ngb-datepicker')[0];
      if (!cal) { if (n - t > 8) end(false); return }
      var label = ', ' + (+d[2]) + '-' + M[+d[1] - 1] + ', ' + d[0];
      var day = Array.from(cal.querySelectorAll('.ngb-dp-day')).filter(function(e){ return low(e.getAttribute('aria-label')).slice(-label.length) === label && !e.classList.contains('hidden') })[0];
      if (day) { if (day.classList.contains('disabled')) return end(false); (day.firstElementChild || day).click(); step = 6; t = n }
      else { var nx = cal.querySelector('button[aria-label="Next month"]'); if (!nx || nx.disabled) return end(false); nx.click() }
    }
    else if (step === 6 && n - t > 1) {
      var ok = val(st[0]).indexOf(low(q.from)) === 0 && val(st[1]).indexOf(low(q.to)) === 0 && val(all('button.search-field--date')[0]);
      var b = all('button.search-submit')[0];
      if (!ok || !b) return end(false);
      b.click(); step = 7;
    }
  }, 700);
};
// Sayt qayta kirishni soʻrasa, ilovaga xabar beradi
setInterval(function(){
  if (window.__logging) return;
  var f = document.querySelector('form.login__form');
  if ((f && f.offsetWidth > 0) || location.href.indexOf('/auth/') >= 0) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'needlogin' }));
}, 3000);
// Google ilova ichidagi oynadan (WebView) kirishga ruxsat bermaydi: tugma oʻrniga izoh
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
var pending = sessionStorage.getItem('urx_search');
if (pending) search(JSON.parse(pending));
var prev = '', again = 0;
setInterval(function(){
  var all = Object.values(localStorage).concat(Object.values(sessionStorage), document.cookie).join(' ');
  var out = Array.prototype.some.call(document.querySelectorAll('a,button,li,span'), function(e){ return /^\\s*(chiqish|выйти|выход|log ?out)\\s*$/i.test(e.textContent) });
  var el = document.getElementById('ur_msg');
  var live = (all.match(/eyJ[\\w-]+\\.eyJ[\\w-]+\\./g) || []).some(function(t){ try { var x = JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp; return !x || x * 1000 > Date.now() } catch (e) { return true } });
  var s = JSON.stringify({ type: 'state', login: out || live, text: el ? el.textContent : '' });
  if (s !== prev || (!out && !live && ++again % 15 === 0)) { prev = s; window.ReactNativeWebView.postMessage(s) }
}, 2000);
})(); true;`;

// Bekat qidirish: yashirin oynada saytning oʻz roʻyxatidan 3 harf boʻyicha
const findScript = q => `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz') return;
clearInterval(window.__find);
var q = ${JSON.stringify(q)}, n = 0, t = 0, opened = false;
var all = function(s){ return Array.from(document.querySelectorAll(s)).filter(function(e){ return e.offsetWidth > 0 && !e.closest('#urx') }) };
var done = function(ok, list){ clearInterval(window.__find); window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'stations', q: q, ok: ok, list: list || [] })) };
window.__find = setInterval(function(){
  if (++n > 30) return done(t > 0, []);
  var box = all('input').filter(function(e){ return e.type !== 'hidden' && e.type !== 'date' }).pop();
  if (!box) { var st = all('button.search-field--station')[0]; if (st && !opened) { st.click(); opened = true } else if (n % 8 === 0) opened = false; return }
  if (!t) { box.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, q); ['input','change','keyup'].forEach(function(x){ box.dispatchEvent(new Event(x, { bubbles: true })) }); t = n; return }
  if (n - t < 3) return;
  var key = function(s){ return s.toLowerCase().replace(/['ʻʼ‘’]/g, '') };
  var list = all('.station-list__item').map(function(e){ return e.textContent.trim() }).filter(function(x){ return key(x).indexOf(key(q)) >= 0 });
  if (list.length || n - t > 10) done(true, list.slice(0, 30));
}, 400);
})(); true;`;

// Yoʻlovchilarni saytning "Mening sayohatdagi hamrohlarim" boʻlimiga qoʻshadigan skript.
// Formani toʻldirish funksiyalari content.js dan olinadi.
const PASSENGERS = 'https://eticket.uzrailpass.uz/uz/cabinet/passengers';
const FILL = code.slice(code.indexOf('/*FILL*/'), code.indexOf('/*ENDFILL*/'));
const SYNC = code.slice(code.indexOf('/*SYNC*/'), code.indexOf('/*ENDSYNC*/'));
const syncScript = list => `(function(){
if (location.hostname !== 'eticket.uzrailpass.uz' || window.__sync) return;
window.__sync = true;
var PASSENGERS_URL = ${JSON.stringify(PASSENGERS)};
function visible(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
function norm(t) { return (t || '').toUpperCase().replace(/['\`\\u2018\\u2019\\u02BB\\u02BC]/g, '').replace(/\\s+/g, ' ').trim(); }
${FILL}
${SYNC}
syncRun(${JSON.stringify(list)});
})(); true;`;

export default function App() {
  useKeepAwake();
  const webs = useRef([]);
  const shown = useRef(0);
  const [view, setView] = useState(0);
  const web = { get current() { return webs.current[shown.current]; } };
  const show = i => { shown.current = i; setView(i); setSite(true); };
  const app = useRef(null);
  const timers = useRef([]);
  const [site, setSite] = useState(false);
  const [job, setJob] = useState(null);
  const jobErr = useRef('');
  const [tgAuth, setTgAuth] = useState(null);
  // Hamrohlar navbati: yangi yoʻlovchi ishlayotgan jarayonni uzib qoʻymaydi
  const queue = useRef([]);
  const current = useRef([]);
  const busy = useRef(false);
  const waitAuth = useRef(null);
  const authTries = useRef(0);
  const [night, setNight] = useState(false);
  const [lookup, setLookup] = useState(false);
  const finder = useRef(null);
  const query = useRef('');
  const runFind = () => query.current && finder.current?.injectJavaScript(findScript(query.current));

  const toUi = m => app.current?.injectJavaScript(`onNative(${JSON.stringify(m)}); true;`);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tgAuth) { setTgAuth(null); return true; }
      if (!site) return false;
      setSite(false); return true;
    });
    return () => sub.remove();
  }, [site, tgAuth]);

  // Xizmat ishlab turganda saytga har soniyada "tik" yuboradi
  const task = async () => {
    while (BackgroundService.isRunning()) {
      webs.current.forEach(w => w?.injectJavaScript("window.__tick && window.__tick({type:'tick'}); true;"));
      await new Promise(ok => setTimeout(ok, 1000));
    }
  };

  const toggleBg = async () => {
    try {
      if (BackgroundService.isRunning()) { await BackgroundService.stop(); toUi({ type: 'bg', on: false }); return; }
      await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
      await BackgroundService.start(task, {
        taskName: 'bilet', taskTitle: 'Bilet kuzatilmoqda', taskDesc: 'Ilovani yopib tashlamang',
        taskIcon: { name: 'ic_launcher', type: 'mipmap' },
      });
      toUi({ type: 'bg', on: true });
      await IntentLauncher.startActivityAsync('android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', { data: 'package:uz.bilet.kuzatuv' });
    } catch (e) { Alert.alert('Fon rejimi', String(e.message || e)); }
  };

  const parse = e => { try { return JSON.parse(e.nativeEvent.data); } catch { return {}; } };

  // Sahifa 40 soniyada ochilmasa yoki xato bersa, qayta yuklanadi
  const loads = useRef([]);
  const loadStart = i => () => { clearTimeout(loads.current[i]); loads.current[i] = setTimeout(() => webs.current[i]?.reload(), 40000); };
  const loadEnd = i => () => clearTimeout(loads.current[i]);
  const loadError = i => () => { clearTimeout(loads.current[i]); loads.current[i] = setTimeout(() => webs.current[i]?.reload(), 5000); };

  const cfgs = useRef([]);
  const fails = useRef([]);
  const applyCfg = m => {
    webs.current[m.slot]?.injectJavaScript(`(function(){
      if (location.hostname !== 'eticket.uzrailpass.uz') return;
      var c = ${JSON.stringify(m.cfg)};
      Object.keys(c).forEach(function(k){ sessionStorage.setItem('urx_' + k, JSON.stringify(c[k])) });
      sessionStorage.setItem('urxs_pins', JSON.stringify(${JSON.stringify(m.pins || '')}));
      sessionStorage.setItem('urx_open', '1');
      var url = ${JSON.stringify(m.url || '')};
      if (url) location.href = url;
      else if (c.on) { sessionStorage.setItem('urx_search', JSON.stringify(${JSON.stringify(m.q || null)})); location.href = '/uz/home'; }
      else location.reload();
    })(); true;`);
  };

  const saveTg = u => {
    if (!u || !u.id) return;
    const name = /^\w{3,32}$/.test(u.username || '') ? '@' + u.username : `ID ${Number(u.id)} (username yoʻq)`;
    SecureStore.setItemAsync('tguser', name).then(() => toUi({ type: 'tguser', name })).catch(() => {});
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

  // Telegram orqali kirish: faqat Telegram oynasi koʻrinadi, sayt fonda qabul qiladi
  const openTg = async () => {
    const origin = 'https://eticket.uzrailpass.uz';
    const q = `origin=${encodeURIComponent(origin)}&return_to=${encodeURIComponent(origin + '/uz/auth/login')}&request_access=write`;
    try {
      const html = await (await fetch(`https://oauth.telegram.org/embed/uzrailpass_bot?${q}`, { headers: { 'User-Agent': UA, Referer: origin + '/' } })).text();
      const id = (html.match(/TWidgetLogin\.init\(\s*['"][^'"]*['"]\s*,\s*(\d+)/) || html.match(/bot_id["'=:\s]+(\d+)/) || [])[1];
      if (!id) throw new Error('bot_id');
      setTgAuth(`https://oauth.telegram.org/auth?bot_id=${id}&${q}`);
    } catch { Alert.alert('Telegram', 'Telegram orqali kirish ochilmadi. Telefon yoki pochta orqali kiring.'); }
  };
  // true: manzilni Telegram oynasi ochaveradi
  const tgStep = url => {
    if (url.startsWith('tg:')) { Linking.openURL(url).catch(() => Alert.alert('Telegram', 'Telegram ilovasi topilmadi')); return false; }
    if (!url.startsWith('https://eticket.uzrailpass.uz/')) return true;
    if (url.includes('tgAuthResult=')) {
      SecureStore.deleteItemAsync('eticket');
      tgFromUrl(url);
      webs.current[0]?.injectJavaScript(`location.href = ${JSON.stringify(url)}; location.reload(); true;`);
    }
    setTgAuth(null);
    return false;
  };

  const onUi = e => {
    const m = parse(e);
    if (m.a === 'tglogin') openTg();
    if (m.a === 'notify') api('/notify', m).catch(() => {});
    if (m.a === 'bot') api('/link', { key: m.key }).then(r => {
      toUi({ type: 'bot', linked: r.linked, err: m.open ? r.error : undefined });
      if (m.open && r.url) Linking.openURL(r.url).catch(() => {});
    }).catch(() => m.open && toUi({ type: 'bot', err: 'Server bilan aloqa yoʻq' }));
    if (m.a === 'ticket') tgContact().then(tg => api('/ticket', { ...m, tg }))
      .then(r => toUi({ type: 'ticket', ok: r.ok, err: r.error })).catch(() => toUi({ type: 'ticket' }));
    if (m.a === 'site') show(m.slot || 0);
    if (m.a === 'cred' || m.a === 'forget') SecureStore.deleteItemAsync('tguser');
    if (m.a === 'cred') SecureStore.setItemAsync('eticket', JSON.stringify({ u: m.u, p: m.p })).then(() => { tries.current = []; lastLogin.current = 0; login(); });
    if (m.a === 'forget') SecureStore.deleteItemAsync('eticket');
    if (m.a === 'bg') toggleBg();
    if (m.a === 'order' || m.a === 'status') tgContact().then(tg => fetch(SERVER + '/' + m.a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...m, tg }) }))
      .then(r => r.json()).then(r => toUi({ ...r, type: m.a, plan: m.plan })).catch(() => toUi({ type: 'ordererr' }));
    if (m.a === 'report') report(m.data || m);
    if (m.a === 'link') Linking.openURL(m.url).catch(() => {});
    if (m.a === 'apply') active.current[m.slot] = !!m.cfg.on;
    if (m.a === 'apply') { cfgs.current[m.slot] = m; fails.current[m.slot] = 0; applyCfg(m); }
    if (m.a === 'learn') { setSite(true); web.current?.injectJavaScript("window.__urxCmd && window.__urxCmd('learn'); true;"); }
    if (m.a === 'sync') { queue.current = [...queue.current.filter(o => !m.pax.some(x => x.doc === o.doc)), ...m.pax]; if (!busy.current) startSync(); }
    if (m.a === 'theme') setNight(!!m.night);
    if (m.a === 'stations') { query.current = m.q; setLookup(true); runFind(); }
    if (m.a === 'stclose') { query.current = ''; setLookup(false); }
    if (m.a === 'save') saveToPhone(m.uri, m.name);
    if (m.a === 'open') Sharing.shareAsync(m.uri, { mimeType: 'application/pdf' });
    if (m.a === 'test') Vibration.vibrate(VIB[m.tune] || VIB.ring);
    if (m.a === 'tg') {
      const buzz = () => { if (!(m.quiet && new Date().getHours() < 7)) Vibration.vibrate(VIB[m.tune] || VIB.ring); };
      notify(m.text);
      if (m.alert) buzz();
      if (m.text.startsWith('Joy band')) {
        timers.current.push(...[6, 9, 11, 12].map(min => setTimeout(() => {
          const note = min < 12 ? `Toʻlov uchun taxminan ${12 - min} daqiqa qoldi!` : 'Toʻlov vaqti tugadi';
          buzz(); notify(note); toUi({ type: 'remind', text: note });
        }, min * 60000)));
      }
    }
    if (m.a === 'stop') timers.current.forEach(clearTimeout);
  };

  const tries = useRef([]);
  // Parol faqat shu telefonda, shifrlangan xotirada saqlanadi
  const lastLogin = useRef(0);
  const login = async (slot = 0) => {
    // Sessiya umumiy: bir vaqtda bitta urinish. 3 marta oʻtmasa 5 daqiqa kutadi
    if (Date.now() - lastLogin.current < ((tries.current[0] || 0) >= 3 ? 300000 : 40000)) return;
    const raw = await SecureStore.getItemAsync('eticket');
    if (!raw) return;
    const { u, p } = JSON.parse(raw);
    lastLogin.current = Date.now();
    tries.current[0] = (tries.current[0] || 0) + 1;
    webs.current[slot]?.injectJavaScript(`if (location.hostname === 'eticket.uzrailpass.uz' && window.__urxLogin) window.__urxLogin(${JSON.stringify(u)}, ${JSON.stringify(p)}); true;`);
  };

  // Navbat: har 5 soniyada keyingi yoqilgan oyna soʻrov yuboradi
  const active = useRef([]);
  const turn = useRef(2);
  useEffect(() => {
    const t = setInterval(() => {
      for (let k = 1; k <= 3; k++) {
        const i = (turn.current + k) % 3;
        if (active.current[i]) { turn.current = i; webs.current[i]?.injectJavaScript('window.__urxGo = Date.now(); true;'); break; }
      }
    }, 5000);
    return () => clearInterval(t);
  }, []);

  // PDF telefondagi tanlangan papkaga saqlanadi (papka bir marta soʻraladi)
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
        if (!old) throw new Error('papka yoʻq');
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
    toUi({ type: 'pdf', uri }); notify('Chipta PDF Chiptalar boʻlimiga saqlandi');
    report({ pdf: data });
  };

  const startSync = () => {
    if (!queue.current.length) return;
    busy.current = true; jobErr.current = ''; authTries.current = 0;
    current.current = queue.current.splice(0);
    setJob({ id: Date.now(), list: current.current });
  };

  const endSync = () => {
    busy.current = false;
    if (queue.current.length) return startSync();
    setJob(null);
    if (shown.current === 3) { shown.current = 0; setView(0); setSite(false); }
  };

  const failSync = msg => {
    clearTimeout(waitAuth.current); waitAuth.current = null;
    current.current.forEach(p => toUi({ type: 'sync', doc: p.doc, ok: false, msg }));
    queue.current.forEach(p => toUi({ type: 'sync', doc: p.doc, ok: false, msg }));
    current.current = []; queue.current = [];
    Alert.alert('Hamrohlarim boʻlimiga qoʻshilmadi', msg);
    endSync();
  };

  const onSync = e => {
    const m = parse(e);
    if (m.type === 'sync') { toUi(m); current.current = current.current.filter(p => p.doc !== m.doc); if (!m.ok) jobErr.current = m.msg; }
    // Kirilmagan: avval akkauntga kiriladi, keyin qolgan yoʻlovchilar davom etadi
    if (m.type === 'syncauth') {
      if (++authTries.current > 2) return failSync('Saytda akkauntga kirib boʻlmadi.');
      setJob(null); lastLogin.current = 0; login(0);
      waitAuth.current = setTimeout(() => failSync('Akkauntga kirilmadi. Profil boʻlimida login va parolni tekshiring.'), 60000);
    }
    if (m.type !== 'syncdone') return;
    if (!jobErr.current) return endSync();
    Alert.alert('Hamrohlarim boʻlimiga qoʻshilmadi', jobErr.current, [{ text: 'Yopish', onPress: endSync }]);
  };

  const onSite = slot => e => {
    const m = { ...parse(e), slot };
    if (m.type === 'state') {
      if (m.login) tries.current[0] = 0;
      else login(slot);
    }
    if (m.type === 'needlogin') login(slot);
    if (m.type === 'tguser') saveTg(m.user);
    if (m.type === 'auth') {
      toUi(m);
      if (m.result === 'ok') {
        if (waitAuth.current) { clearTimeout(waitAuth.current); waitAuth.current = null; setJob({ id: Date.now(), list: current.current }); }
        tries.current[0] = 0;
        webs.current.forEach((w, i) => i !== slot && w?.injectJavaScript("document.querySelector('form.login__form') && location.reload(); true;"));
        if (active.current[slot] && cfgs.current[slot]) applyCfg(cfgs.current[slot]);
      } else if (tries.current[0] === 3) notify('Akkauntga kirib boʻlmadi. Parolni tekshiring yoki Telegram orqali kiring');
    }
    if (m.type === 'search') {
      if (m.ok) fails.current[slot] = 0;
      else {
        fails.current[slot] = (fails.current[slot] || 0) + 1;
        if (fails.current[slot] < 4) setTimeout(() => active.current[slot] && applyCfg(cfgs.current[slot]), 15000);
        else notify('Qidiruv bajarilmadi. Internet va akkauntni tekshiring');
      }
    }
    if (m.type === 'pdf') savePdf(m.data);
    else if (m.type === 'options') setSite(false);
    else if (['watch', 'tg', 'pay', 'state', 'current', 'check'].includes(m.type)) toUi(m);
    if (m.type === 'pay') { active.current[slot] = false; setSite(false); }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: night ? '#0C1022' : '#F3F5FF' }}>
        <StatusBar barStyle={night ? 'light-content' : 'dark-content'} backgroundColor={night ? '#0C1022' : '#F3F5FF'} />
        <UpdateBar />
        <View style={{ flex: 1 }}>
          {[0, 1, 2].map(i => <View key={i} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: view === i ? 1 : 0 }}>
            <WebView ref={w => { webs.current[i] = w; }} source={{ uri: SITE }} userAgent={UA} javaScriptEnabled thirdPartyCookiesEnabled injectedJavaScript={INJECT} onMessage={onSite(i)} onLoadStart={loadStart(i)} onLoad={loadEnd(i)} onError={loadError(i)}
              domStorageEnabled sharedCookiesEnabled setSupportMultipleWindows={false} scalesPageToFit setBuiltInZoomControls setDisplayZoomControls={false}
              onNavigationStateChange={n => { tgFromUrl(n.url); if (n.url.includes('trains-page')) toUi({ type: 'url', url: n.url, slot: i }); }} />
          </View>)}
          {lookup && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 0 }}>
            <WebView ref={finder} source={{ uri: SITE }} userAgent={UA} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled scalesPageToFit
              injectedJavaScript="var m=document.querySelector('meta[name=viewport]');if(m)m.content='width=1100';true;" onLoadEnd={runFind}
              onMessage={e => { const m = parse(e); if (m.type === 'stations') toUi(m); }} />
          </View>}
          {job && <View key={job.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: view === 3 ? 1 : 0 }}>
            <WebView ref={w => { webs.current[3] = w; }} source={{ uri: PASSENGERS }} userAgent={UA} javaScriptEnabled thirdPartyCookiesEnabled domStorageEnabled sharedCookiesEnabled scalesPageToFit
              injectedJavaScript={syncScript(job.list)} onMessage={onSync} />
          </View>}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 2, display: site ? 'none' : 'flex' }}>
            <WebView ref={app} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} overScrollMode="never" source={{ html: ui, baseUrl: 'https://app.local/' }} onMessage={onUi} domStorageEnabled />
          </View>
          {tgAuth && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 3, backgroundColor: '#fff' }}>
            <Pressable onPress={() => setTgAuth(null)} style={{ padding: 16, backgroundColor: '#229ED9' }}><Text style={{ color: '#fff', fontWeight: '700' }}>← Yopish</Text></Pressable>
            <WebView source={{ uri: tgAuth }} userAgent={UA} javaScriptEnabled domStorageEnabled thirdPartyCookiesEnabled sharedCookiesEnabled setSupportMultipleWindows={false}
              originWhitelist={['https://*', 'tg://*']} onShouldStartLoadWithRequest={r => tgStep(r.url)} />
          </View>}
        </View>
        {site && <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 16, backgroundColor: '#1D4ED8' }}>
          <Pressable onPress={() => setSite(false)}><Text style={{ color: '#fff', fontWeight: '700' }}>← Ilovaga qaytish</Text></Pressable>
          <Pressable onPress={() => web.current?.reload()}><Text style={{ color: '#fff' }}>Yangilash</Text></Pressable>
        </View>}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
