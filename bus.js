// busgo.uz bilan to'g'ridan-to'g'ri ishlash (WebView'siz). To'lov hali yo'q.
import * as Store from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
const API = 'https://api.busgo.uz/api/';
async function device() {
  let d = await Store.getItemAsync('busdev');
  if (!d) {
    d = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
    await Store.setItemAsync('busdev', d);
  }
  return d;
}
async function call(path, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(API + path, { method: body ? 'POST' : 'GET', signal: ctl.signal, body: body && JSON.stringify(body),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-device-id': await device(), 'x-device-platform': 'web' } });
    const j = await r.json();
    if (!r.ok || j.success === false) throw Object.assign(new Error(j.message || 'Server xatosi ' + r.status), { status: r.status });
    return j.result;
  } finally { clearTimeout(t); }
}
const q = p => ({ from_city_id: String(p.from), to_city_id: String(p.to), date: p.date, lang: 'uz', hosts: 'mbus.uz' });
// Karta ma'lumoti saqlanmaydi va faqat busgo.uz'ga yuboriladi
const enc = o => ({ send_data: btoa(unescape(encodeURIComponent(JSON.stringify(o)))) });
const uid = async () => { const id = await Store.getItemAsync('bususer'); if (!id) throw new Error('login'); return id; };
const ops = {
  cards: async () => call('my-cards/' + await uid()),
  cardAdd: async p => { const id = await uid(); return call('add-user-card/' + id, enc({ card_number: p.number, expire_date: p.expire, uidd: id, phone: p.phone, phone_ext: '998' })); },
  cardConfirm: async p => call('confirm-user-card/' + await uid(), enc({ verify_code: p.code })),
  pay: async p => {
    const id = await uid();
    return call('payment-card/' + id, enc({ seats: p.seats, did: +p.did, from_city_id: String(p.from), to_city_id: String(p.to), from: String(p.from), to: String(p.to), cardId: String(p.cardId), uidd: id, use_cashback: 'no' }));
  },
  me: async () => !!(await Store.getItemAsync('bususer')),
  sms: p => call('auth/signup', { phone: p.phone, phone_ext: '998', name: p.name, platform: 'web' }),
  verify: async p => {
    const u = await call('auth/verification-phone', { verify_code: p.code, phone: p.phone, phone_ext: '998' });
    if (!u?.uidd) throw new Error('Kod tasdiqlanmadi');
    await Store.setItemAsync('bususer', u.uidd);
  },
  logout: () => Store.deleteItemAsync('bususer'),
  notify: p => Notifications.scheduleNotificationAsync({ content: { title: 'ChiptaBron', body: p.text }, trigger: null }),
  cities: () => call('cities2?lang=uz'),
  trips: p => call('schedule-trips', q(p)),
  seats: p => call(`schedule-trips/${p.trip}?from=${p.from}&to=${p.to}&lang=uz`),
  hold: async p => {
    const id = await Store.getItemAsync('bususer');
    if (!id) throw new Error('login');
    try {
      await call('reserved-seats/' + id, { seat_number: p.seat, trip_id: String(p.trip), action: p.action, from_station_id: String(p.fs), to_station_id: String(p.ts) });
    } catch (e) {
      // Sessiya eskirgan: saqlangan ID o‘chiriladi va qayta kirish so‘raladi
      if (e.status !== 401 && e.status !== 403) throw e;
      await Store.deleteItemAsync('bususer');
      throw new Error('login');
    }
  },
};
export default async function bus(m, toUi) {
  try { toUi({ type: 'bus', id: m.id, data: await ops[m.op](m.p || {}) }); }
  catch (e) { toUi({ type: 'bus', id: m.id, error: e.name === 'AbortError' ? 'Server javob bermadi' : e.message }); }
}
