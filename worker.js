const PRICE = { plus: '12 900', pro: '25 900' };
const MAX_BODY = 8 * 1024 * 1024;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const text = (s, status = 200) => new Response(s, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const tg = (env, method, body, token = env.BOT_TOKEN) => fetch(`https://api.telegram.org/bot${token}/${method}`, body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => { const data = await r.json(); if (!r.ok || !data.ok) throw new Error(data.description || `Telegram HTTP ${r.status}`); return data; });
const secret = async env => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.BOT_TOKEN))).replace(/[^A-Za-z0-9]/g, '');
async function init(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, plan TEXT, dev TEXT, status TEXT, code TEXT, created INTEGER)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY, priv TEXT, pub TEXT)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS users (key TEXT PRIMARY KEY, chat TEXT)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS tickets (msg INTEGER PRIMARY KEY, key TEXT)').run();
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN key TEXT').run(); } catch (_) { /* already migrated */ }
  // Old deployments created orders without the created column; migrate safely.
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN created INTEGER').run(); } catch (_) { /* already migrated */ }
}
const sameBot = env => !env.USER_BOT_TOKEN || env.USER_BOT_TOKEN.trim() === env.BOT_TOKEN.trim();
// Admin bot webhookini o‘rnatadi (tugmalar shu orqali keladi)
const hook = async (env, origin) => tg(env, 'setWebhook', { url: origin + '/telegram', secret_token: await secret(env), allowed_updates: ['callback_query', 'message'] });
// Foydalanuvchi boti webhooki (bitta bot bo‘lsa admin webhooki yetarli)
const userHook = async (env, origin) => sameBot(env) ? hook(env, origin) : tg(env, 'setWebhook', { url: origin + '/userbot', secret_token: await secret(env), allowed_updates: ['message'] }, env.USER_BOT_TOKEN);
const APP_PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEh/r499FOZRYhF8jfr4ii+H7oKH9KBhYFEkGYcJMbzAgNrSGr+in1BN0/Hlm5iB9G76yYE0QyZrHIfMy8xUO+kQ==';
async function botInfo(env, token) {
  try {
    const me = await tg(env, 'getMe', {}, token), w = await tg(env, 'getWebhookInfo', {}, token);
    return `@${me.result.username}\n   webhook: ${w.result.url || 'yo‘q'}${w.result.last_error_message ? '\n   oxirgi xato: ' + w.result.last_error_message : ''}`;
  } catch (e) { return 'xato: ' + e.message; }
}
let lastTest = 0;
async function setup(env, origin) {
  if (!env.BOT_TOKEN || !env.CHAT_ID || !env.DB) return text('BOT_TOKEN, CHAT_ID yoki DB binding sozlanmagan.', 500);
  await init(env);
  let row = await env.DB.prepare('SELECT pub FROM keys WHERE id = 1').first();
  if (!row) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    await env.DB.prepare('INSERT OR IGNORE INTO keys (id, priv, pub) VALUES (1, ?, ?)').bind(JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)), b64(await crypto.subtle.exportKey('spki', k.publicKey))).run();
    row = await env.DB.prepare('SELECT pub FROM keys WHERE id = 1').first();
  }
  await hook(env, origin);
  // Bitta bot ikkala vazifada bo‘lsa, ikkinchi webhook birinchisini o‘chirib yubormasin
  if (!sameBot(env)) await userHook(env, origin);
  // CHAT_ID ga haqiqatan xabar yetishini tekshiradi (daqiqada bir marta)
  let test = 'daqiqada bir marta yuboriladi, keyinroq qayta oching';
  if (Date.now() - lastTest > 60000) {
    lastTest = Date.now();
    try { await tg(env, 'sendMessage', { chat_id: String(env.CHAT_ID).trim(), text: '🧪 Sinov: server admin botga xabar yubora oladi.' }); test = 'YUBORILDI (admin botni tekshiring)'; }
    catch (e) { test = 'XATO: ' + e.message; }
  }
  return text(`Sinov xabari: ${test}\n\nAdmin bot: ${await botInfo(env, env.BOT_TOKEN)}\n\nFoydalanuvchi boti: ${env.USER_BOT_TOKEN ? await botInfo(env, env.USER_BOT_TOKEN) : 'USER_BOT_TOKEN kiritilmagan'}\n\nIlova kaliti mosligi: ${row.pub === APP_PUB ? 'HA' : 'YO‘Q (obuna ilovada yoqilmaydi)'}\n\nOchiq kalit:\n${row.pub}\n`);
}
async function sign(env, plan, dev) {
  const row = await env.DB.prepare('SELECT priv FROM keys WHERE id = 1').first();
  if (!row) throw new Error('Imzo kaliti topilmadi. /setup ni oching.');
  const key = await crypto.subtle.importKey('jwk', JSON.parse(row.priv), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = Math.floor(Date.now() / 1000).toString(36);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${plan}|${dev}|${t}`));
  return `${plan}.${t}.${b64(sig).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}`;
}
const isKey = k => /^[a-f0-9]{32}$/.test(String(k || ''));
const LINE = '━━━━━━━━━━━━━━';
const chatOf = async (env, key) => isKey(key) ? (await env.DB.prepare('SELECT chat FROM users WHERE key = ?').bind(key).first())?.chat : null;
// Faqat shu ilovaga ulangan chatga yuboradi; xato bo‘lsa asosiy ish to‘xtamaydi
async function toUser(env, key, message, extra = {}) {
  try {
    const chat = env.USER_BOT_TOKEN && await chatOf(env, key);
    if (!chat) return false;
    await tg(env, 'sendMessage', { chat_id: chat, text: message, ...extra }, env.USER_BOT_TOKEN);
    return true;
  } catch (_) { return false; }
}
async function userBot(env, msg) {
  if (!msg || msg.chat?.type !== 'private') return;
  const key = String(msg.text || '').trim().match(/^(?:\/start(?:@\w+)?\s+)?([a-f0-9]{32})$/i)?.[1]?.toLowerCase();
  let reply = '👋😊 Assalomu alaykum!\n\n🔗 Botni ulash uchun ilovada: Profil → Bot va murojaat → Botni ulash.';
  if (key) {
    await env.DB.prepare('INSERT OR REPLACE INTO users (key, chat) VALUES (?, ?)').bind(key, String(msg.chat.id)).run();
    reply = `🎉✨ Bot muvaffaqiyatli ulandi! 🤖\n${LINE}\nEndi shu yerga keladi:\n🔍 kuzatuv va avto-bron sozlamalari\n🎫 bron qilingan chiptalar\n💬 murojaatlaringizga javoblar\n\n🚆💨 Oq yo‘l! 🌟`;
  }
  await tg(env, 'sendMessage', { chat_id: msg.chat.id, text: reply }, env.USER_BOT_TOKEN);
}
async function link(env, m) {
  if (!env.USER_BOT_TOKEN) throw new Error('Foydalanuvchi boti hali sozlanmagan');
  if (!isKey(m.key)) throw new Error('Kalit noto‘g‘ri');
  const me = await tg(env, 'getMe', {}, env.USER_BOT_TOKEN);
  return { linked: !!(await chatOf(env, m.key)), url: `https://t.me/${me.result.username}?start=${m.key}` };
}
async function watchNotice(env, m) {
  const w = m.watch;
  if (!w) throw new Error('Kuzatuv ma’lumoti yo‘q');
  await toUser(env, m.key, `🔍✨ Kuzatuv yoqildi! 🚀\n${LINE}\n🚉 ${clean(w.from, 60)} ➡️ ${clean(w.to, 60)}\n📅 Sana: ${clean(w.date, 20)}\n🚆 Poyezd: ${clean(w.train || 'istalgan', 20)}\n👥 Yo‘lovchilar: ${clean(w.n, 3)}\n${w.auto ? '⚡ Avto-bron: yoqilgan' : '🔔 Avto-bron: o‘chiq, joy chiqsa xabar beriladi'}\n\n👀 Joy qidirilmoqda… ⏳\n📱 Ilovani yopib tashlamang 🙏`);
}
const KIND = { pay: '💳 To‘lov', idea: '💡 Taklif', complaint: '⚠️ Shikoyat', refund: '↩️ To‘lovni qaytarish arizasi' };
async function ticket(env, m) {
  const body = clean(m.text, 1000).trim();
  if (!KIND[m.kind] || body.length < 5) throw new Error('Murojaat matni yoki turi noto‘g‘ri');
  if (!(await chatOf(env, m.key))) throw new Error('Javob olish uchun avval Telegram botni ulang');
  const sent = await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: `📩 Yangi murojaat\n${LINE}\n📌 Turi: ${KIND[m.kind]}\n📱 Qurilma ID: ${clean(m.dev || '-', 8)}${contact(m)}\n\n📝 ${body}\n${LINE}\n↪️ Javob berish uchun shu xabarga “Reply” qiling.` });
  await env.DB.prepare('INSERT OR REPLACE INTO tickets (msg, key) VALUES (?, ?)').bind(sent.result.message_id, m.key).run();
  await toUser(env, m.key, `📨✅ Murojaatingiz qabul qilindi!\n📌 ${KIND[m.kind]}\n\n⏳ Javobni shu yerda kuting 💙`);
}
async function adminReply(env, msg) {
  if (!msg || String(msg.chat?.id) !== String(env.CHAT_ID).trim() || !msg.reply_to_message) return;
  const row = await env.DB.prepare('SELECT key FROM tickets WHERE msg = ?').bind(msg.reply_to_message.message_id).first();
  if (!row) return;
  const ok = !!msg.text && await toUser(env, row.key, `💬👨‍💻 Murojaatingizga javob keldi!\n${LINE}\n${msg.text.slice(0, 3500)}\n${LINE}\n🤝 Savol qolsa, ilovadan yana yozing.`);
  await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, reply_to_message_id: msg.message_id, text: ok ? '✅ Javob foydalanuvchiga yuborildi' : '❌ Yuborilmadi. Faqat matn yuboriladi va foydalanuvchi botni bloklamagan bo‘lishi kerak.' });
}
const approved = plan => {
  const p = plan === 'pro' ? { n: 'Pro 👑', days: 30, seats: 20 } : { n: 'Plus ⚡', days: 7, seats: 5 };
  return `🎉🎊 OBUNANGIZ TAYYOR!!! 🎊🎉\n${LINE}\n✅ To‘lovingiz tasdiqlandi\n⭐ Tarif: ${p.n}\n📅 Muddat: ${p.days} kun\n🎫 Joylar: ${p.seats} ta\n💵 To‘lov: ${PRICE[plan]} so‘m\n${LINE}\n📲 Obuna yoqilishi uchun:\n1️⃣ Ilovani oching\n2️⃣ Profil → Tariflar bo‘limiga kiring\n3️⃣ Bir necha soniya kuting\n\n🚀 Endi nima qilasiz?\n🔍 Kuzatuvni yoqing\n⚡ Avto-bron joyni o‘zi band qiladi\n🔔 Xabarlar shu botga keladi\n\n💬 Savol bo‘lsa: Profil → Bot va murojaat\n\n🙏 Bizni tanlaganingiz uchun rahmat!\n🚆💨 Oq yo‘l! 🌟`;
};
async function button(env, q) {
  if (!q || String(q.message?.chat.id) !== String(env.CHAT_ID).trim()) {
    if (q) await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: '⚠️ Bu chat CHAT_ID ga mos emas', show_alert: true });
    return;
  }
  const [act, id] = String(q.data || '').split(':');
  if (!['ok', 'no'].includes(act) || !/^[a-f0-9]{32}$/.test(id || '')) { await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: '⚠️ So‘rov noto‘g‘ri' }); return; }
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  let note = !o ? '🔎 Bu buyurtma bazada yo‘q. Ilovadan qayta “To‘ladim” bosing.' : o.status === 'ok' ? 'ℹ️ Allaqachon tasdiqlangan' : o.status === 'no' ? 'ℹ️ Allaqachon rad etilgan' : '🔎 Buyurtma holati noma’lum';
  if (o && o.status === 'wait') {
    const ok = act === 'ok', code = ok ? await sign(env, o.plan, o.dev) : null;
    await env.DB.prepare('UPDATE orders SET status = ?, code = ? WHERE id = ?').bind(ok ? 'ok' : 'no', code, id).run();
    note = ok ? '✅ Ruxsat berildi' : '❌ Rad etildi';
    await toUser(env, o.key, ok ? approved(o.plan) : '❌ To‘lov tasdiqlanmadi.\n🧾 Chek bilan ilovadan murojaat yuboring.');
    await tg(env, 'editMessageText', { chat_id: env.CHAT_ID, message_id: q.message.message_id, text: `${q.message.text}\n\n${note}` });
  }
  let alert = note;
  if (!o) {
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders').first();
    const from = String(q.message.text || '').match(/Server: (\S+)/)?.[1] || 'belgisiz (eski yoki boshqa kod)';
    alert = `Bazada yo‘q: #${id.slice(0, 6)}\nXabarni yuborgan: ${from}\nTugmani qabul qilgan: ${env.HOST}\nBazadagi buyurtmalar: ${c?.n}`.slice(0, 200);
  }
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text: alert, show_alert: !o });
}
async function order(env, m) {
  if (!PRICE[m.plan] || !/^[A-Z2-9]{8}$/.test(String(m.dev || ''))) throw new Error('Tarif yoki qurilma ID noto‘g‘ri');
  const old = await env.DB.prepare("SELECT id, created FROM orders WHERE dev = ? AND plan = ? AND status = 'wait' ORDER BY created DESC LIMIT 1").bind(m.dev, m.plan).first();
  const key = isKey(m.key) ? m.key : null;
  // 1 daqiqa ichida takror bosilsa, adminga qayta xabar yuborilmaydi
  if (old && Date.now() - old.created < 60000) { await env.DB.prepare('UPDATE orders SET key = ? WHERE id = ?').bind(key, old.id).run(); return { id: old.id }; }
  // Kutilayotgan buyurtma bo‘lsa ham admin xabarni qayta oladi
  const id = old?.id || crypto.randomUUID().replace(/-/g, '');
  if (old) await env.DB.prepare('UPDATE orders SET key = ? WHERE id = ?').bind(key, id).run();
  else await env.DB.prepare("INSERT INTO orders (id, plan, dev, status, code, created, key) VALUES (?, ?, ?, 'wait', NULL, ?, ?)").bind(id, m.plan, m.dev, Date.now(), key).run();
  // Yozuv haqiqatan saqlanganini tekshirmasdan tugmali xabar yuborilmaydi
  if (!(await env.DB.prepare('SELECT id FROM orders WHERE id = ?').bind(id).first())) throw new Error('Buyurtma bazaga saqlanmadi');
  try { await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: `💰 To‘lovni tekshiring\n━━━━━━━━━━━━━━\n⭐ Tarif: ${m.plan === 'pro' ? 'Pro' : 'Plus'}\n💵 Summa: ${PRICE[m.plan]} so‘m (foydalanuvchi “To‘ladim” bosdi)\n📱 Qurilma ID: ${m.dev}\n🖥 Server: ${env.HOST} #${id.slice(0, 6)}${contact(m)}\n\n🔎 taps kabinetida tushum borligini ko‘rgach ruxsat bering.`, reply_markup: { inline_keyboard: [[{ text: '✅ Obunaga ruxsat berish', callback_data: 'ok:' + id }, { text: '❌ Rad etish', callback_data: 'no:' + id }]] } }); }
  catch (e) { if (!old) await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(id).run(); throw e; }
  return { id };
}
const clean = (v, n = 300) => String(v ?? '').replace(/[<>]/g, '').slice(0, n);
const contact = m => m.tg ? `\n✈️ Telegram: ${clean(m.tg, 60).replace(/\n/g, ' ')}` : '';
const num = v => Number(String(v ?? '').split(/[.,]\d{2}(?!\d)/)[0].replace(/\D/g, ''));
// Talaba chegirmasi 50%: asl narx to‘lanadigan summadan hisoblanadi.
// Chegirmasiz yo‘lovchi ham bo‘lsa, joylar narxi bir xil deb olinadi (≈).
function priceLine(t) {
  const price = clean(t.price || '-', 30), paid = num(t.price), disc = Number(t.disc) || 0, n = Math.max(Number(t.n) || disc, disc);
  if (!(disc > 0 && paid > 0)) return `💵 Narx: ${price}${paid ? ' so‘m' : ''}`;
  const full = Math.round(paid * n / (n - disc * 0.5));
  const old = String(full).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `💵 Narx: <s>${disc < n ? '≈ ' : ''}${old} so‘m</s> ➡️ ${price} so‘m`;
}
async function report(env, m) {
  if (m.pdf) {
    if (typeof m.pdf !== 'string' || m.pdf.length > 7 * 1024 * 1024 || !m.pdf.startsWith('JVBER')) throw new Error('PDF noto‘g‘ri yoki juda katta');
    const bytes = Uint8Array.from(atob(m.pdf), c => c.charCodeAt(0));
    const f = new FormData(); f.append('chat_id', env.CHAT_ID); f.append('caption', `🎫 Chipta PDF${contact(m)}`); f.append('document', new Blob([bytes], { type: 'application/pdf' }), 'chipta.pdf');
    await tg(env, 'sendDocument', f);
  } else if (m.ticket) {
    const t = m.ticket;
    const speed = /^\d{1,3}(\.\d{1,2})?$/.test(t.secs || '') ? `⚡⏱ ${t.secs} soniyada bron qilindi!` : null;
    const message = ['🎉🥳 Joy band qilindi! ✅', speed, LINE, `🚉 ${clean(t.route)}`, `🚆 Poyezd: ${clean(t.train || '-')}`, `💺 Vagon: ${clean(t.car || '-')}, joy: ${clean(t.seats || '-')}`, `📅 Sana: ${clean(t.date || '-')} ${clean(t.time || '')}`, priceLine(t), Number(t.disc) > 0 ? `🎓 Talaba chegirmasi qo‘llandi: ${clean(t.disc, 2)} yo‘lovchi` : null, `👤 Yo‘lovchi: ${clean(t.names || '-')}`].filter(Boolean).join('\n');
    // Ustiga chizilgan asl narx faqat HTML rejimida ko‘rinadi
    const html = s => message.includes('<s>') ? s.split(/(<\/?s>)/).map(x => /^<\/?s>$/.test(x) ? x : x.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('') : s;
    const extra = message.includes('<s>') ? { parse_mode: 'HTML' } : {};
    await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: html(message + contact(m)), ...extra });
    await toUser(env, m.key, html(`${message}\n${LINE}\n⏰ To‘lov uchun taxminan 12 daqiqa bor!\n💳 Ilovani oching va to‘lang 👉📲`), extra);
  } else throw new Error('Hisobot ma’lumoti yo‘q');
}
// Sovg‘a kodlari: admin botda /kod buyrug‘i bilan yaratiladi
async function giftInit(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS gifts (code TEXT PRIMARY KEY, plan TEXT, uses INTEGER)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS gift_uses (code TEXT, dev TEXT, signed TEXT, PRIMARY KEY (code, dev))').run();
}
async function giftCommand(env, msg) {
  if (!msg || String(msg.chat?.id) !== String(env.CHAT_ID).trim()) return false;
  const [cmd, a, b, c] = String(msg.text || '').trim().split(/\s+/);
  const name = String(cmd || '').split('@')[0];
  if (name !== '/kod' && name !== '/bekor') return false;
  const say = t => tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: t });
  await giftInit(env);
  if (name === '/bekor') {
    const r = await env.DB.prepare('UPDATE gifts SET uses = 0 WHERE code = ?').bind(String(a || '').toUpperCase()).run();
    await say(r.meta.changes ? '✅ Kod bekor qilindi' : '🔎 Bunday kod topilmadi');
    return true;
  }
  const plan = String(a || '').toLowerCase(), uses = Number(b || 1);
  const code = c ? c.toUpperCase() : 'CB-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  if (!PRICE[plan] || !Number.isInteger(uses) || uses < 1 || uses > 100 || !/^[A-Z0-9-]{8,32}$/.test(code)) {
    await say('Namuna:\n/kod pro — 1 kishilik Pro kod\n/kod plus 5 — 5 kishilik Plus kod\n/kod pro 3 DOSTLAR2027 — o‘zingiz tanlagan kod (kamida 8 belgi)\n/bekor KOD — kodni to‘xtatish');
    return true;
  }
  const r = await env.DB.prepare('INSERT OR IGNORE INTO gifts (code, plan, uses) VALUES (?, ?, ?)').bind(code, plan, uses).run();
  await say(r.meta.changes ? `🎁 Kod: ${code}\n⭐ Tarif: ${plan === 'pro' ? 'Pro' : 'Plus'}\n👥 ${uses} ta telefon uchun` : '⚠️ Bu kod allaqachon bor. Boshqasini tanlang.');
  return true;
}
async function redeem(env, m) {
  const code = String(m.code || '').toUpperCase(), dev = String(m.dev || '');
  if (!/^[A-Z0-9-]{8,32}$/.test(code) || !/^[A-Z2-9]{8}$/.test(dev)) throw new Error('Kod noto‘g‘ri.');
  await giftInit(env);
  const old = await env.DB.prepare('SELECT signed FROM gift_uses WHERE code = ? AND dev = ?').bind(code, dev).first();
  if (old) return { code: old.signed };
  const g = await env.DB.prepare('UPDATE gifts SET uses = uses - 1 WHERE code = ? AND uses > 0 RETURNING plan').bind(code).first();
  if (!g) throw new Error('Kod noto‘g‘ri yoki limiti tugagan.');
  const signed = await sign(env, g.plan, dev);
  await env.DB.prepare('INSERT OR IGNORE INTO gift_uses (code, dev, signed) VALUES (?, ?, ?)').bind(code, dev, signed).run();
  return { code: signed };
}
const limits = new Map();
function limited(ip) { const now = Date.now(), item = limits.get(ip); if (!item || now - item.start > 60000) { limits.set(ip, { start: now, count: 1 }); return false; } item.count++; return item.count > 120; }
export default {
  async fetch(req, env) {
    const { pathname, origin, host } = new URL(req.url);
    env = { ...env, HOST: host };
    // Nusxalashda qo‘shilib qolgan bo‘shliqlar tokenni buzmasin
    for (const n of ['BOT_TOKEN', 'USER_BOT_TOKEN', 'CHAT_ID']) if (env[n]) env[n] = String(env[n]).trim();
    try {
      if (req.method === 'GET') return pathname === '/setup' ? await setup(env, origin) : text('Ishlayapti');
      if (req.method !== 'POST') return text('Method not allowed', 405);
      if (+req.headers.get('content-length') > MAX_BODY) return text('So‘rov juda katta', 413);
      if (pathname !== '/telegram' && pathname !== '/userbot' && limited(req.headers.get('CF-Connecting-IP') || 'unknown')) return json({ error: 'Juda ko‘p so‘rov. Keyinroq urinib ko‘ring.' }, 429);
      if (!env.DB || !env.BOT_TOKEN || !env.CHAT_ID) return json({ error: 'Server sozlamalari to‘liq emas' }, 500);
      if (pathname === '/telegram') {
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await secret(env)) return text('', 403);
        const u = await req.json();
        try { await button(env, u.callback_query); }
        catch (e) { // xato sababi adminga ko‘rinsin
          await tg(env, 'answerCallbackQuery', { callback_query_id: u.callback_query.id, text: ('Xato: ' + e.message).slice(0, 190), show_alert: true }).catch(() => {});
        }
        if (sameBot(env) && env.USER_BOT_TOKEN && u.message?.text?.startsWith('/start')) await userBot(env, u.message);
        if (!(await giftCommand(env, u.message))) await adminReply(env, u.message);
        return text('ok');
      }
      if (pathname === '/userbot') {
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await secret(env)) return text('', 403);
        if (env.USER_BOT_TOKEN) await userBot(env, (await req.json()).message);
        return text('ok');
      }
      const m = await req.json();
      if (pathname === '/link') {
        // "Botni ulash" bosilganda bot aynan shu serverga qayta ulanadi
        await init(env);
        if (m.open && env.USER_BOT_TOKEN) await userHook(env, origin).catch(() => {});
        return json(await link(env, m));
      }
      if (pathname === '/notify') { await watchNotice(env, m); return json({ ok: true }); }
      if (pathname === '/remind') return json({ ok: await toUser(env, m.key, `⏰ ${clean(m.text, 200)}`) });
      if (pathname === '/ticket') { await ticket(env, m); return json({ ok: true }); }
      if (pathname === '/order') {
        // Webhook uzilgan bo‘lsa, o‘zi qayta ulanadi
        await init(env); await hook(env, origin).catch(() => {});
        return json(await order(env, m));
      }
      if (pathname === '/redeem') return json(await redeem(env, m));
      if (pathname === '/status') {
        if (!/^[a-f0-9]{32}$/.test(String(m.id || ''))) return json({ status: 'none' });
        const o = await env.DB.prepare('SELECT status, code FROM orders WHERE id = ?').bind(String(m.id)).first(); return json(o || { status: 'none' });
      }
      if (pathname === '/report') { await report(env, m.data || m); return json({ ok: true }); }
      return text('Not found', 404);
    } catch (e) { return json({ error: clean(e.message || 'So‘rov noto‘g‘ri', 240) }, 400); }
  }
};
