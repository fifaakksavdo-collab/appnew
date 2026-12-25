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
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS devices (dev TEXT PRIMARY KEY, key TEXT, data TEXT, seen INTEGER)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY, dev TEXT, key TEXT, kind TEXT, text TEXT, created INTEGER, reply TEXT)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS grants (dev TEXT PRIMARY KEY, plan TEXT, code TEXT, created INTEGER)').run();
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN key TEXT').run(); } catch (_) { /* already migrated */ }
  // Old deployments created orders without the created column; migrate safely.
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN created INTEGER').run(); } catch (_) { /* already migrated */ }
}
const sameBot = env => !env.USER_BOT_TOKEN || env.USER_BOT_TOKEN.trim() === env.BOT_TOKEN.trim();
// Admin bot webhookini o‘rnatadi (tugmalar shu orqali keladi)
const hook = async (env, origin) => tg(env, 'setWebhook', { url: origin + '/telegram', secret_token: await secret(env), allowed_updates: ['callback_query', 'message', 'channel_post'] });
// Foydalanuvchi boti webhooki (bitta bot bo‘lsa admin webhooki yetarli)
const userHook = async (env, origin) => sameBot(env) ? hook(env, origin) : tg(env, 'setWebhook', { url: origin + '/userbot', secret_token: await secret(env), allowed_updates: ['message', 'channel_post', 'callback_query'] }, env.USER_BOT_TOKEN);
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
// ===== Kanaldagi APK =====
const APK_BTN = { inline_keyboard: [[{ text: '📥 Ilovani yuklash', callback_data: 'apk' }]] };
async function apk(env, u) {
  const post = u.channel_post, q = u.callback_query, token = env.USER_BOT_TOKEN || env.BOT_TOKEN;
  if (!post && q?.data !== 'apk') return false;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS apk (id INTEGER PRIMARY KEY, chat TEXT, msg INTEGER)').run();
  if (post) {
    if (!/\.apk$/i.test(post.document?.file_name || '')) return true;
    // Faqat siz admin bo‘lgan kanaldan qabul qilinadi (begona APK tarqalmasin)
    const me = await tg(env, 'getChatMember', { chat_id: post.chat.id, user_id: Number(env.CHAT_ID) }, token).catch(() => null);
    if (!['creator', 'administrator'].includes(me?.result?.status)) return true;
    await env.DB.prepare('INSERT OR REPLACE INTO apk (id, chat, msg) VALUES (1, ?, ?)').bind(String(post.chat.id), post.message_id).run();
    await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: '✅ Yangi APK saqlandi: ' + post.document.file_name }).catch(() => {});
    return true;
  }
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }, token).catch(() => {});
  const row = await env.DB.prepare('SELECT chat, msg FROM apk WHERE id = 1').first();
  const chat_id = q.message.chat.id;
  try {
    if (!row) throw new Error('APK yo‘q');
    // copyMessage faylni tagidagi matni bilan yuboradi
    await tg(env, 'copyMessage', { chat_id, from_chat_id: row.chat, message_id: row.msg }, token);
  } catch (_) {
    await tg(env, 'sendMessage', { chat_id, text: '⏳ Ilova hozircha tayyor emas. Birozdan so‘ng urinib ko‘ring.' }, token).catch(() => {});
  }
  return true;
}
async function userBot(env, msg) {
  if (!msg || msg.chat?.type !== 'private') return;
  const key = String(msg.text || '').trim().match(/^(?:\/start(?:@\w+)?\s+)?([a-f0-9]{32})$/i)?.[1]?.toLowerCase();
  let reply = '👋😊 Assalomu alaykum!\n\n🔗 Botni ulash uchun ilovada: Profil → Bot va murojaat → Botni ulash.';
  if (key) {
    await env.DB.prepare('INSERT OR REPLACE INTO users (key, chat) VALUES (?, ?)').bind(key, String(msg.chat.id)).run();
    reply = `🎉✨ Bot muvaffaqiyatli ulandi! 🤖\n${LINE}\nEndi shu yerga keladi:\n🔍 kuzatuv va avto-bron sozlamalari\n🎫 bron qilingan chiptalar\n💬 murojaatlaringizga javoblar\n\n🚆💨 Oq yo‘l! 🌟`;
  }
  await tg(env, 'sendMessage', { chat_id: msg.chat.id, text: reply, reply_markup: APK_BTN }, env.USER_BOT_TOKEN);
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
  await init(env);
  await env.DB.prepare('INSERT INTO msgs (dev, key, kind, text, created) VALUES (?, ?, ?, ?, ?)').bind(clean(m.dev, 8), m.key, m.kind, body, Date.now()).run();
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
// ===== Admin panel =====
async function sync(env, m) {
  if (!isKey(m.key) || !/^[A-Z2-9]{8}$/.test(String(m.dev || ''))) return;
  // Faqat ruxsat etilgan maydonlar saqlanadi: login va parol bu yerga tushmaydi
  const tickets = (Array.isArray(m.tickets) ? m.tickets : []).slice(0, 30).map(t => ({ route: clean(t.route, 80), train: clean(t.train, 20), date: clean(t.date, 20), car: clean(t.car, 10), seats: clean(t.seats, 40), price: clean(t.price, 20), paid: !!t.paid, at: +t.at || 0 }));
  const d = { tickets, linked: !!m.linked, saved: !!m.saved, plan: clean(m.plan, 5), used: +m.used || 0, seats: +m.seats || 0, until: +m.until || 0,
    watches: (Array.isArray(m.watches) ? m.watches : []).slice(0, 20).map(w => ({ from: clean(w.from, 40), to: clean(w.to, 40), date: clean(w.date, 10), train: clean(w.train, 20), n: +w.n || 1, book: !!w.book, active: !!w.active, total: +w.total || 0, err: +w.err || 0, ok: +w.ok || 0, live: !!w.live })) };
  await env.DB.prepare('INSERT INTO devices (dev, key, data, seen) VALUES (?, ?, ?, ?) ON CONFLICT(dev) DO UPDATE SET data = excluded.data, seen = excluded.seen WHERE devices.key = excluded.key').bind(m.dev, m.key, JSON.stringify(d), Date.now()).run();
  return (await env.DB.prepare('SELECT g.code FROM grants g JOIN devices d ON d.dev = g.dev WHERE g.dev = ? AND d.key = ?').bind(m.dev, m.key).first())?.code;
}
const all2 = async (env, q, v) => (await env.DB.prepare(q).bind(v).all()).results;
async function adminApi(env, req, m) {
  const hash = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  if (!env.ADMIN_PASSWORD || await hash(req.headers.get('X-Admin') || '') !== await hash(env.ADMIN_PASSWORD)) return json({ error: 'Parol noto‘g‘ri' }, 401);
  await init(env);
  const all = async q => (await env.DB.prepare(q).all()).results;
  if (m.do === 'order') {
    const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND status = 'wait'").bind(String(m.id)).first();
    if (!o) return json({ error: 'Buyurtma allaqachon ko‘rib chiqilgan' }, 400);
    const code = m.ok ? await sign(env, o.plan, o.dev) : null;
    const r = await env.DB.prepare("UPDATE orders SET status = ?, code = ? WHERE id = ? AND status = 'wait'").bind(m.ok ? 'ok' : 'no', code, o.id).run();
    if (r.meta.changes) await toUser(env, o.key, m.ok ? approved(o.plan) : '❌ To‘lov tasdiqlanmadi.\n🧾 Chek bilan ilovadan murojaat yuboring.');
  }
  if (m.do === 'grant') {
    const u = await env.DB.prepare('SELECT key FROM devices WHERE dev = ?').bind(String(m.dev)).first();
    if (!u || !PRICE[m.plan]) return json({ error: 'Foydalanuvchi yoki tarif topilmadi' }, 400);
    await env.DB.prepare('INSERT OR REPLACE INTO grants (dev, plan, code, created) VALUES (?, ?, ?, ?)').bind(m.dev, m.plan, await sign(env, m.plan, m.dev), Date.now()).run();
    await toUser(env, u.key, '🎁 Sizga ' + (m.plan === 'pro' ? 'Pro' : 'Plus') + ' obuna berildi! Yoqilishi uchun ilovani oching.');
  }
  if (m.do === 'reply') {
    const t = await env.DB.prepare('SELECT key FROM msgs WHERE id = ?').bind(+m.id).first();
    const body = clean(m.text, 3000).trim();
    if (!t || !body || !(await toUser(env, t.key, '💬👨‍💻 Murojaatingizga javob keldi!\n\n' + body))) return json({ error: 'Javob yuborilmadi' }, 400);
    await env.DB.prepare('UPDATE msgs SET reply = ? WHERE id = ?').bind(body, +m.id).run();
  }
  let note = '';
  await giftInit(env);
  if (m.do === 'msg' || m.do === 'all') {
    const body = clean(m.text, 3000).trim();
    if (!body) return json({ error: 'Matn bo‘sh' }, 400);
    const to = m.do === 'msg' ? await all2(env, 'SELECT key FROM devices WHERE dev = ?', String(m.dev)) : await all2(env, 'SELECT DISTINCT d.key FROM devices d JOIN users u ON u.key = d.key LIMIT 40 OFFSET ?', +m.from || 0);
    let n = 0;
    for (const u of to) if (await toUser(env, u.key, body)) n++;
    note = n + ' ta foydalanuvchiga yuborildi' + (m.do === 'all' && to.length === 40 ? '. Davomi bor: tugmani yana bosing' : '');
  }
  if (m.do === 'gift') {
    const uses = Math.min(100, Math.max(1, Math.floor(+m.uses) || 1));
    if (!PRICE[m.plan]) return json({ error: 'Tarif noto‘g‘ri' }, 400);
    await env.DB.prepare('INSERT INTO gifts (code, plan, uses) VALUES (?, ?, ?)').bind('CB-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase(), m.plan, uses).run();
  }
  if (m.do === 'cancel') await env.DB.prepare('UPDATE gifts SET uses = 0 WHERE code = ?').bind(String(m.code)).run();
  if (m.do === 'del') await env.DB.prepare('DELETE FROM devices WHERE dev = ?').bind(String(m.dev)).run();
  return json({
    note,
    gifts: await all('SELECT code, plan, uses FROM gifts ORDER BY rowid DESC LIMIT 200'),
    users: (await all('SELECT d.dev, d.data, d.seen, u.chat IS NOT NULL AS bot FROM devices d LEFT JOIN users u ON u.key = d.key ORDER BY d.seen DESC LIMIT 500')).map(r => ({ dev: r.dev, seen: r.seen, bot: !!r.bot, ...JSON.parse(r.data) })),
    orders: await all('SELECT id, dev, plan, status, created FROM orders ORDER BY created DESC LIMIT 300'),
    grants: await all('SELECT dev, plan, created FROM grants'),
    msgs: await all('SELECT id, dev, kind, text, created, reply FROM msgs ORDER BY id DESC LIMIT 200')
  });
}
const ADMIN_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChiptaBron admin</title>
<style>:root{color-scheme:light dark;--bg:#f3f5fb;--c:#fff;--t:#111a33;--m:#69748f;--l:#e4e8f3;--a:#4f5df0;--g:#0fa968;--y:#e8a100;--r:#e04c4c}
@media(prefers-color-scheme:dark){:root{--bg:#0b1020;--c:#141b30;--t:#edf0fc;--m:#919bbb;--l:#242e4b}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--t)}button,input,select,textarea{font:inherit;border:1px solid var(--l);border-radius:10px;padding:8px 13px;background:var(--c);color:var(--t)}button{cursor:pointer;font-weight:600;margin:2px 0}button.pri{background:var(--a);border-color:var(--a);color:#fff}input,textarea{width:100%;margin:4px 0}h2{margin:0 0 14px;font-size:24px}
#app{display:grid;grid-template-columns:230px 1fr;min-height:100vh}nav{background:linear-gradient(170deg,#141c46,#26307a);color:#fff;padding:20px 12px;display:flex;flex-direction:column;gap:4px}nav b{padding:0 12px 14px;font-size:17px}nav button{background:none;border:0;color:#c9d0f5;text-align:left}nav button.on{background:#ffffff22;color:#fff}main{padding:26px;min-width:0}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px;margin:14px 0}.k{background:var(--c);border:1px solid var(--l);border-radius:16px;padding:16px;overflow-wrap:anywhere;box-shadow:0 6px 18px #1020500d}.k b.v{display:block;font-size:30px;line-height:1.3}.m{color:var(--m)}.p{display:inline-block;padding:1px 9px;border-radius:99px;margin:5px 4px 0 0;font-size:12px;background:#8882}.ok{color:var(--g)}.no{color:var(--r)}.wait{color:var(--y)}
.bar{height:7px;background:var(--l);border-radius:9px;margin:8px 0}.bar i{display:block;height:100%;background:var(--a);border-radius:9px}#dr{position:fixed;inset:0 0 0 auto;width:min(520px,100%);background:var(--bg);box-shadow:-10px 0 40px #0007;padding:20px;overflow:auto}#login{max-width:340px;margin:18vh auto;padding:26px;background:var(--c);border:1px solid var(--l);border-radius:20px;display:grid;gap:8px}[hidden]{display:none!important}
@media(max-width:700px){#app{display:block}nav{flex-direction:row;overflow-x:auto;padding:8px;white-space:nowrap}nav b{display:none}main{padding:14px}}
:root{--a:#0A34A8;--b:#1668E8}:root[data-t=winter]{--a:#0369C9;--b:#0891B2}:root[data-t=green]{--a:#047857;--b:#0E8A8A}:root[data-t=sunset]{--a:#D6246E;--b:#EA580C}:root[data-t=night]{color-scheme:dark;--a:#0E2A78;--b:#1C55B8;--bg:#081026;--c:#121C3A;--t:#F3F5FF;--m:#B3C0E4;--l:#2B3B6B}
nav{background:linear-gradient(165deg,var(--a),var(--b))}nav b{display:flex;align-items:center;gap:10px}.logo{width:40px;height:40px;border-radius:12px;box-shadow:0 6px 16px #0005}#login .logo{width:76px;height:76px;justify-self:center}#login h2{text-align:center}
button.pri,main button:active{background:linear-gradient(120deg,var(--a),var(--b));border:0;color:#fff}.bar i{background:linear-gradient(90deg,var(--a),var(--b))}
h2#h{background:linear-gradient(120deg,var(--a),var(--b));color:#fff;padding:22px 24px;border-radius:20px;box-shadow:0 12px 28px #1020502a}.k{border-top:3px solid var(--b)}.k b.v{color:var(--b)}
.th{margin-top:auto;display:flex;gap:8px;padding:14px 10px;flex:none}.th button{width:26px;height:26px;padding:0;border-radius:50%;border:2px solid #fff;flex:none;background:linear-gradient(135deg,var(--x),var(--y))}

.k{border:0;border-radius:22px;padding:18px;box-shadow:0 10px 26px #1a2a6c17;transition:transform .2s,box-shadow .2s}.k:hover{transform:translateY(-3px);box-shadow:0 18px 34px #1a2a6c2b}.p{font-weight:700;padding:3px 11px}.p.ok{background:#10b98122}.p.no{background:#ef444422}.p.wait{background:#f59e0b2b}
.g>.k:has(>b.v){position:relative;overflow:hidden;color:#fff;min-height:122px;font-weight:600}.g>.k>b.v{color:#fff;font-size:36px;margin-top:10px}.g>.k:has(>b.v):nth-child(1){background:linear-gradient(135deg,#4F6BFF,#8B5CF6)}.g>.k:has(>b.v):nth-child(2){background:linear-gradient(135deg,#059669,#34D399)}.g>.k:has(>b.v):nth-child(3){background:linear-gradient(135deg,#0284C7,#22D3EE)}.g>.k:has(>b.v):nth-child(4){background:linear-gradient(135deg,#EA580C,#FBBF24)}.g>.k:has(>b.v):nth-child(5){background:linear-gradient(135deg,#DB2777,#F472B6)}.g>.k:has(>b.v):nth-child(6){background:linear-gradient(135deg,#7C3AED,#C084FC)}.g>.k:has(>b.v):nth-child(7){background:linear-gradient(135deg,#D97706,#F59E0B)}.g>.k:has(>b.v):nth-child(8){background:linear-gradient(135deg,#DC2626,#FB7185)}.g>.k:has(>b.v):nth-child(9){background:linear-gradient(135deg,#0F766E,#2DD4BF)}.k[data-user]{cursor:pointer;background:linear-gradient(180deg,color-mix(in srgb,var(--b) 14%,var(--c)),var(--c) 75px)}.k[data-user]>b:first-child{font-size:16px}.g>.k:not(:has(>b.v)):not([data-user]){border-left:6px solid var(--b)}.g>.k:has(.p.wait){border-left-color:#f59e0b}.g>.k:has(.p.no):not([data-user]){border-left-color:#ef4444}

body{min-height:100vh;background:radial-gradient(circle at 8% 12%,color-mix(in srgb,var(--b) 45%,transparent),transparent 38%),radial-gradient(circle at 92% 8%,#f43f5e33,transparent 34%),radial-gradient(circle at 70% 95%,#10b98133,transparent 40%),var(--bg);background-attachment:fixed}
nav{position:sticky;top:14px;height:calc(100vh - 28px);margin:14px 0 14px 14px;border-radius:28px;overflow:auto;background:color-mix(in srgb,var(--a) 62%,transparent);backdrop-filter:blur(22px) saturate(170%);-webkit-backdrop-filter:blur(22px) saturate(170%);border:1px solid #ffffff40;box-shadow:0 20px 44px #0a15404d,inset 0 1px 0 #ffffff55}
nav button{border-radius:16px;padding:11px 14px;transition:.25s}nav button:hover{background:#ffffff1f;transform:translateX(5px)}nav button.on{background:linear-gradient(120deg,#fff,#e8edff);color:var(--a);box-shadow:0 8px 20px #0004}
main button,#login button,#dr button{position:relative;overflow:hidden;border-radius:14px;transition:transform .2s,box-shadow .2s}main button:hover,#login button:hover,#dr button:hover{transform:translateY(-2px);box-shadow:0 8px 18px #1a2a6c33}main button::after,#login button::after,#dr button::after{content:'';position:absolute;top:0;bottom:0;width:35%;left:-60%;transform:skewX(-20deg);background:linear-gradient(90deg,transparent,#ffffff8c,transparent);transition:left .5s}button:hover::after{left:130%!important}
.k,#login{background-color:color-mix(in srgb,var(--c) 78%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);animation:up .5s backwards}.g>.k:nth-child(2){animation-delay:.07s}.g>.k:nth-child(3){animation-delay:.14s}.g>.k:nth-child(n+4){animation-delay:.21s}@keyframes up{from{opacity:0;translate:0 18px}}
.still .k{animation:none}
h2#h{position:relative;overflow:hidden}.gar{position:fixed;top:0;left:0;right:0;display:flex;justify-content:space-around;z-index:5;pointer-events:none;border-top:2px solid #64748b88}.gar i{width:9px;height:13px;border-radius:50%;background:currentColor;color:#f43f5e;box-shadow:0 0 12px 3px currentColor;animation:blink 1.4s infinite alternate}.gar i:nth-child(3n+2){color:#fbbf24;animation-delay:.45s}.gar i:nth-child(3n){color:#34d399;animation-delay:.9s}@keyframes blink{to{opacity:.3;box-shadow:none}}
.snow{position:fixed;top:-20px;z-index:4;pointer-events:none;color:#fff;text-shadow:0 0 4px #60a5fa;animation:fall linear infinite}@keyframes fall{to{translate:30px 105vh;rotate:360deg}}
@media(max-width:700px){nav{position:sticky;top:12px;height:auto;margin:10px;z-index:3}nav .th{margin:0;padding:6px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.snow{display:none}}
.g>.k:has(>b.v){padding-right:74px}
*{scrollbar-width:none}*::-webkit-scrollbar{display:none}
.g>.k,.g>.k:not(:has(>b.v)):not([data-user]),#out>.k,.g>.k:has(.p.wait),.g>.k:has(.p.no):not([data-user]),#login{border:0;border-radius:26px}
.g>.k:not(:has(>b.v)),#out>.k{--tone:#8b5cf6;position:relative;overflow:hidden;background:radial-gradient(circle at 100% 0,color-mix(in srgb,var(--tone) 30%,transparent),transparent 55%),radial-gradient(circle at 0 100%,#ec489918,transparent 50%),color-mix(in srgb,var(--c) 88%,transparent)}
.g>.k:has(.p.ok):not(:has(>b.v)){--tone:#10b981}.g>.k:has(.p.wait):not(:has(>b.v)){--tone:#f59e0b}.g>.k:has(.p.no):not([data-user]){--tone:#f43f5e}.k[data-user]{--tone:#6366f1}
.ic{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;vertical-align:-4px;margin-right:8px;flex:none}.badge{position:absolute;right:14px;top:14px;width:48px;height:48px;border-radius:16px;background:#ffffff2e;display:grid;place-items:center}.badge .ic{width:26px;height:26px;margin:0}
</style>
<div class="gar" id="gar"></div><div id="login"><img class="logo" alt="" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAMAAADVRocKAAAAwFBMVEUbIyMsWKBfj+MOKlogadVUbaZgTSPhERiUodZeYVzspRFeGQ2aZhapDRWblp+XZmTp2t3+yyEvS2HgnJ/44KDpWGT51WM5g+2njmhzhqcFPp7fsF3dtM2tzPg4RDSbL1GzhyfmNkjmcYtgeMKac45bM2XEfAlIOYZ5g3QBOJIBSKvo6vsBKXjP1/oDWMkHU7kQZtb29vy0xfiPqe2nufMKQ5fb4vwpeOYALYKYs/MvNy5umetMectqiM/Hy/OQAAXJiOM9AAAAQHRSTlP/////////////////////////////////////////////////////////////////////////////////////73leyQAAEGlJREFUeNp1Wol2ozoSRQIR8AK0t9hx1u70mzHEIWaxgwHn//9qbpXYnJepnLi95V7VqlKpjbefZPfDe5/5brf7FJ6zcWfmeGxD3PP5bBiG6zpR4jiOaxpnYzwZjUYT23Uf8Ql9yni7/0Pw+YnnSnzq559gEK47e7SNsT0ZTSY2AZy9KIr2mZrNHvHSnky2wWI08ceGMcavJvgBXPxpCdS+3vX4M+AY47M72S5WIJidz94h2jtq4wIdtPZ4sjgEo8nYsG08nHsCcU0jutfKEaQjwWsNHs8z2wXMYuS65sw77JPMAdHZtp8BDNUWWyiHf2Ep40eCK4N97vIWHJLDQiSuP19sfd9VHpbvuvYjuQRajQiZ4Mf2P4vFqCHY/ezZT20YbZuOIRezfCaUeF27SgjleZ5P4PbYIOMs/rHZ/YYxGR0OKxip94FZq90VzScZ5gp9twvDUORCxPG7wKOQG5cWPrLJ2jYIyC/s+vF4tOo0aGzkyN1OVUMCIa7h4zgkAbwWuNZtYeGDCUWWywGKlcNSEwrUxjj48zoVVVpxSL7lO7JO/m318TvjN/DvHwIRZf8THBYwuvHIfkACnM9jCGKoD9Pdm6grldeiqPKW4AfjhNfrh5VmM7LQajRB7tEPlm8TPjl6wvCG0QDWMq2LVIjd7t+O1ejxEP9DWg0DAgpmAfrMNGdknzO5G/af6EQ2gAVrf+4QEVlal7V4u4IPRSVEOBBNIPcSjzFHlCvcWW7m5m5HyQx8w0YEbVsCtgV+w1qKKqwdYujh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"><h2>ChiptaBron admin</h2><input id="pw" type="password" placeholder="Admin paroli"><button class="pri" data-go="1">Kirish</button></div>
<div id="app" hidden><nav id="nav"></nav><main><h2 id="h"></h2><input id="q" placeholder="Qurilma ID yoki yo‘nalish bo‘yicha qidirish"><div id="out"></div></main></div><aside id="dr" hidden></aside>
<script>
const LOGO='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAMAAADVRocKAAAAwFBMVEUbIyMsWKBfj+MOKlogadVUbaZgTSPhERiUodZeYVzspRFeGQ2aZhapDRWblp+XZmTp2t3+yyEvS2HgnJ/44KDpWGT51WM5g+2njmhzhqcFPp7fsF3dtM2tzPg4RDSbL1GzhyfmNkjmcYtgeMKac45bM2XEfAlIOYZ5g3QBOJIBSKvo6vsBKXjP1/oDWMkHU7kQZtb29vy0xfiPqe2nufMKQ5fb4vwpeOYALYKYs/MvNy5umetMectqiM/Hy/OQAAXJiOM9AAAAQHRSTlP/////////////////////////////////////////////////////////////////////////////////////73leyQAAEGlJREFUeNp1Wol2ozoSRQIR8AK0t9hx1u70mzHEIWaxgwHn//9qbpXYnJepnLi95V7VqlKpjbefZPfDe5/5brf7FJ6zcWfmeGxD3PP5bBiG6zpR4jiOaxpnYzwZjUYT23Uf8Ql9yni7/0Pw+YnnSnzq559gEK47e7SNsT0ZTSY2AZy9KIr2mZrNHvHSnky2wWI08ceGMcavJvgBXPxpCdS+3vX4M+AY47M72S5WIJidz94h2jtq4wIdtPZ4sjgEo8nYsG08nHsCcU0jutfKEaQjwWsNHs8z2wXMYuS65sw77JPMAdHZtp8BDNUWWyiHf2Ep40eCK4N97vIWHJLDQiSuP19sfd9VHpbvuvYjuQRajQiZ4Mf2P4vFqCHY/ezZT20YbZuOIRezfCaUeF27SgjleZ5P4PbYIOMs/rHZ/YYxGR0OKxip94FZq90VzScZ5gp9twvDUORCxPG7wKOQG5cWPrLJ2jYIyC/s+vF4tOo0aGzkyN1OVUMCIa7h4zgkAbwWuNZtYeGDCUWWywGKlcNSEwrUxjj48zoVVVpxSL7lO7JO/m318TvjN/DvHwIRZf8THBYwuvHIfkACnM9jCGKoD9Pdm6grldeiqPKW4AfjhNfrh5VmM7LQajRB7tEPlm8TPjl6wvCG0QDWMq2LVIjd7t+O1ejxEP9DWg0DAgpmAfrMNGdknzO5G/af6EQ2gAVrf+4QEVlal7V4u4IPRSVEOBBNIPcSjzFHlCvcWW7m5m5HyQx8w0YEbVsCtgV+w1qKKqwdYujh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',TH=[['blue','#0A34A8','#1668E8'],['winter','#0369C9','#0891B2'],['green','#047857','#0E8A8A'],['sunset','#D6246E','#EA580C'],['night','#081026','#1C55B8']];
function theme(t){document.documentElement.dataset.t=t;try{localStorage.setItem('cb_theme',t)}catch(x){}}
try{theme(localStorage.getItem('cb_theme')||'blue')}catch(x){theme('blue')}
for(let i=0;i<18;i++){document.getElementById('gar').appendChild(document.createElement('i'))}
for(let i=0;i<26;i++){const f=document.createElement('span');f.className='snow';f.textContent='❄';f.style.cssText='left:'+Math.random()*100+'vw;font-size:'+(8+Math.random()*12)+'px;opacity:'+(.4+Math.random()*.5)+';animation-duration:'+(8+Math.random()*10)+'s;animation-delay:-'+Math.random()*16+'s';document.body.appendChild(f)}
const IC={home:'M3 11l9-8 9 8v10h-6v-6H9v6H3z',users:'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3a4 4 0 010 8M18 15c3 1 4 3 4 6',search:'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',ticket:'M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 7v10',card:'M3 6h18v12H3zM3 10h18M7 15h4',chat:'M4 5h16v11H9l-5 4z',send:'M3 11l18-8-8 18-2-8z',gift:'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7C9 2 5 5 8 7M12 7c3-5 7-2 4 0',wifi:'M3 9a14 14 0 0118 0M6 13a9 9 0 0112 0M9.500 17a4 4 0 015 0M12 20h0',link:'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',bolt:'M13 2L4 14h7l-1 8 9-12h-7z',coin:'M12 21a9 9 0 100-18 9 9 0 000 18zM15 9c-1-2-6-2-6 0s6 2 6 5-5 3-6 1M12 6v12',phone:'M7 2h10v20H7zM11 18h2',sync:'M20 11a8 8 0 00-14-4L4 9M4 4v5h5M4 13a8 8 0 0014 4l2-2M20 20v-5h-5'};
const I=k=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="'+IC[k]+'"/></svg>';
let D,P='',seen=-1,tab=0,sel='',flt='all',off=0;const $=i=>document.getElementById(i);
const e=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const T=t=>t?new Date(t).toLocaleString('ru-RU'):'—';
const btn=(t,a,v)=>'<button data-'+a+'="'+e(v)+'">'+t+'</button> ';
const flag=(b,y,n)=>'<span class="p '+(b?'ok':'no')+'">'+(b?'● '+y:'○ '+n)+'</span>';
const card=(h,x)=>'<div class="k"'+(x||'')+'>'+h+'</div>';
const grid=a=>a.length?'<div class="g">'+a.join('')+'</div>':'<p class="m">Hozircha ma’lumot yo‘q</p>';
const online=u=>Date.now()-u.seen<420000,auto=u=>u.watches.some(w=>w.active&&w.book);
const NAMES=['Boshqaruv','Foydalanuvchilar','Kuzatuvlar','Chiptalar','To‘lovlar','Murojaatlar','Xabarnoma','Sovg‘a kodlari'];
const F={all:['Hammasi',()=>true],on:['Onlayn',online],no:['Ulanmagan',u=>!u.linked],auto:['Avto-bron',auto],paid:['Obunachi',u=>u.plan!='free']};
async function load(x){const r=await fetch('/admin/api',{method:'POST',headers:{'X-Admin':P},body:JSON.stringify(x||{})}),j=await r.json();if(!r.ok){alert(j.error);return}D=j;if(j.note)alert(j.note);$('login').hidden=true;$('app').hidden=false;draw()}
const user=u=>card('<b>'+I('phone')+' '+e(u.dev)+'</b> '+flag(online(u),'onlayn','oflayn')+'<br>'+flag(u.linked,'akkaunt ulangan','ulanmagan')+flag(auto(u),'avto-bron','avto-bron o‘chiq')+flag(u.bot,'bot','botsiz')+'<div class="bar"><i style="width:'+Math.min(100,u.seats?u.used/u.seats*100:0)+'%"></i></div>'+e(u.plan)+' · '+u.used+'/'+u.seats+' joy<br><span class="m">'+T(u.seen)+'</span>',' data-user="'+e(u.dev)+'"');
const watch=(w,d)=>card('<b>'+e(w.from)+' → '+e(w.to)+'</b><br>'+e(w.date)+' · poyezd '+e(w.train||'istalgan')+' · '+w.n+' joy<br>'+'<span class="p '+(!w.active?'no">● To‘xtatilgan':w.live?'ok">● Kuzatilyapti':'wait">● Boshlanmoqda')+'</span>'+flag(w.book,'avto-bron','faqat xabar')+'<br><span class="m">'+e(d)+' · '+w.total+' tekshiruv, '+(w.ok||0)+' yaxshi, '+w.err+' xato</span>');
const ticket=(t,d)=>card('<b>'+I('ticket')+' '+e(t.route)+'</b><br>'+e(t.date)+' · poyezd '+e(t.train)+'<br>Vagon '+e(t.car||'—')+', joy '+e(t.seats||'—')+' · '+e(t.price||'—')+'<br>'+flag(t.paid,'to‘langan','to‘lanmagan')+'<br><span class="m">'+e(d)+' · '+T(t.at)+'</span>');
const ST={wait:'kutilmoqda',ok:'tasdiqlangan',no:'rad etilgan'};
const order=o=>card('<b>'+e(o.plan).toUpperCase()+'</b> · '+e(o.dev)+'<br>'+ST[o.status]+'<br><span class="m">'+T(o.created)+'</span><br>'+(o.status=='wait'?btn('Tasdiqlash','ok',o.id)+btn('Rad etish','no',o.id):''));
const msg=m=>card('<b>'+e(m.kind)+'</b> · '+e(m.dev)+'<p>'+e(m.text)+'</p><span class="m">'+T(m.created)+'</span><br>'+(m.reply?'↪ '+e(m.reply):'<input id="r'+m.id+'" placeholder="Javob"> '+btn('Yuborish','reply',m.id)));
function draw(){document.body.classList.toggle('still',seen==tab);seen=tab;const q=$('q').value.toLowerCase(),has=x=>JSON.stringify(x).toLowerCase().includes(q),U=D.users;
$('nav').innerHTML='<b><img class="logo" alt="" src="'+LOGO+'">ChiptaBron</b>'+NAMES.map((n,i)=>'<button class="'+(i==tab?'on':'')+'" data-tab="'+i+'">'+I(['home','users','search','ticket','card','chat','send','gift'][i])+n+'</button>').join('')+btn(I('sync')+'Yangilash','go',1)+'<div class="th">'+TH.map(t=>'<button aria-label="'+t[0]+'" data-th="'+t[0]+'" style="--x:'+t[1]+';--y:'+t[2]+'"></button>').join('')+'</div>';
$('h').textContent=NAMES[tab];$('q').hidden=!tab||tab>5;let h='';
if(!tab){const n=(t,v)=>card(t+'<b class="v">'+v+'</b>'),money=D.orders.filter(o=>o.status=='ok').reduce((s,o)=>s+(o.plan=='pro'?25900:12900),0);
h=grid([n('Foydalanuvchilar',U.length),n('Onlayn',U.filter(online).length),n('Akkaunt ulangan',U.filter(u=>u.linked).length),n('Avto-bron yoniq',U.filter(auto).length),n('Faol kuzatuvlar',U.reduce((s,u)=>s+u.watches.filter(w=>w.active).length,0)),n('Chiptalar',U.reduce((s,u)=>s+(u.tickets||[]).length,0)),n('Kutilayotgan to‘lov',D.orders.filter(o=>o.status=='wait').length),n('Javobsiz murojaat',D.msgs.filter(m=>!m.reply).length),n('Tasdiqlangan tushum, so‘m',money.toLocaleString('ru-RU'))])+'<h3>Tariflar taqsimoti</h3>'+['free','plus','pro'].map(p=>{const c=U.filter(u=>u.plan==p).length;return p+': '+c+'<div class="bar"><i style="width:'+(U.length?c/U.length*100:0)+'%"></i></div>'}).join('')}
if(tab==1)h=Object.keys(F).map(k=>btn((k==flt?'✓ ':'')+F[k][0],'f',k)).join('')+grid(U.filter(F[flt][1]).filter(has).map(user));
if(tab==2)h=grid(U.flatMap(u=>u.watches.filter(w=>has([u.dev,w])).map(w=>watch(w,u.dev))));
if(tab==3)h=grid(U.flatMap(u=>(u.tickets||[]).filter(t=>has([u.dev,t])).map(t=>ticket(t,u.dev))));
if(tab==4)h=grid(D.orders.filter(has).map(order));
if(tab==5)h=grid(D.msgs.filter(has).map(msg));
if(tab==6)h=card('Botni ulagan barcha foydalanuvchilarga xabar<textarea id="bt" rows="5"></textarea>'+btn('Hammaga yuborish','all',1));
if(tab==7)h=card('Yangi kod<br><select id="gp"><option value="plus">Plus</option><option value="pro">Pro</option></select><input id="gu" type="number" min="1" max="100" value="1">'+btn('Kod yaratish','gift',1))+grid(D.gifts.map(g=>card('<b>'+e(g.code)+'</b><br>'+e(g.plan)+' · qoldi: '+g.uses+'<br>'+(g.uses>0?btn('Bekor qilish','cancel',g.code):''))));
$('out').innerHTML=h;if(!tab)$('out').querySelector('.g').querySelectorAll('.k').forEach((c,i)=>c.insertAdjacentHTML('beforeend','<span class="badge">'+I(['users','wifi','link','bolt','search','ticket','card','chat','coin'][i])+'</span>'));drawer()}
function drawer(){const u=D.users.find(u=>u.dev==sel);$('dr').hidden=!u;if(!u)return;const g=D.grants.find(g=>g.dev==sel);
$('dr').innerHTML=btn('✕ Yopish','close',1)+grid([user(u)])+'<h3>Xabar yuborish</h3><textarea id="dt" rows="3"></textarea>'+btn('Botga yuborish','msg',1)+btn('Ro‘yxatdan o‘chirish','del',1)+'<h3>Obuna berish</h3>'+btn('Plus · 7 kun','grant','plus')+btn('Pro · 30 kun','grant','pro')+(g?'<p class="m">Oxirgi berilgan: '+e(g.plan)+', '+T(g.created)+'</p>':'')+'<p class="m">Amaldagi obuna muddati: '+T(u.until)+'</p><h3>Kuzatuvlar</h3>'+grid(u.watches.map(w=>watch(w,u.dev)))+'<h3>Chiptalar</h3>'+grid((u.tickets||[]).map(t=>ticket(t,u.dev)))+'<h3>To‘lovlar</h3>'+grid(D.orders.filter(o=>o.dev==sel).map(order))+'<h3>Murojaatlar</h3>'+grid(D.msgs.filter(m=>m.dev==sel).map(msg))}
document.addEventListener('click',ev=>{const b=ev.target.closest('button,[data-user]');if(!b)return;const d=b.dataset;
if(d.th){theme(d.th)}else if(d.go){P=P||$('pw').value;load().then(()=>{if(!D)P=''})}else if(d.tab){tab=+d.tab;sel='';draw()}else if(d.f){flt=d.f;draw()}else if(d.user){sel=d.user;drawer()}else if(d.close){sel='';drawer()}
else if(d.grant){if(confirm(sel+' uchun '+d.grant+' obuna berilsinmi?'))load({do:'grant',dev:sel,plan:d.grant})}
else if(d.ok||d.no){if(confirm(d.ok?'To‘lov tasdiqlansinmi?':'To‘lov rad etilsinmi?'))load({do:'order',id:d.ok||d.no,ok:!!d.ok})}
else if(d.msg)load({do:'msg',dev:sel,text:$('dt').value});
else if(d.all){if(confirm('Hammaga yuborilsinmi?')){const t=$('bt').value;load({do:'all',text:t,from:off}).then(()=>{off=D.note.includes('Davomi')?off+40:0;$('bt').value=t})}}
else if(d.del){if(confirm(sel+' ro‘yxatdan o‘chirilsinmi?')){const v=sel;sel='';load({do:'del',dev:v})}}
else if(d.gift)load({do:'gift',plan:$('gp').value,uses:$('gu').value});
else if(d.cancel){if(confirm('Kod bekor qilinsinmi?'))load({do:'cancel',code:d.cancel})}
else if(d.reply){const i=b.parentNode.querySelector('input');load({do:'reply',id:d.reply,text:i.value})}});
$('q').oninput=draw;setInterval(()=>{if(D&&!$('app').hidden&&$('dr').hidden&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)&&tab<6)load()},30000);
</script>`;
const limits = new Map();
function limited(ip) { const now = Date.now(), item = limits.get(ip); if (!item || now - item.start > 60000) { limits.set(ip, { start: now, count: 1 }); return false; } item.count++; return item.count > 120; }
export default {
  async fetch(req, env) {
    const { pathname, origin, host } = new URL(req.url);
    env = { ...env, HOST: host };
    // Nusxalashda qo‘shilib qolgan bo‘shliqlar tokenni buzmasin
    for (const n of ['BOT_TOKEN', 'USER_BOT_TOKEN', 'CHAT_ID']) if (env[n]) env[n] = String(env[n]).trim();
    try {
      if (req.method === 'GET' && pathname === '/admin') return new Response(ADMIN_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });
      if (req.method === 'GET') return pathname === '/setup' ? await setup(env, origin) : text('Ishlayapti');
      if (req.method !== 'POST') return text('Method not allowed', 405);
      if (+req.headers.get('content-length') > MAX_BODY) return text('So‘rov juda katta', 413);
      if (pathname !== '/telegram' && pathname !== '/userbot' && limited(req.headers.get('CF-Connecting-IP') || 'unknown')) return json({ error: 'Juda ko‘p so‘rov. Keyinroq urinib ko‘ring.' }, 429);
      if (!env.DB || !env.BOT_TOKEN || !env.CHAT_ID) return json({ error: 'Server sozlamalari to‘liq emas' }, 500);
      if (pathname === '/telegram') {
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await secret(env)) return text('', 403);
        const u = await req.json();
        if (sameBot(env) && await apk(env, u)) return text('ok');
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
        if (env.USER_BOT_TOKEN) { const u = await req.json(); if (!(await apk(env, u))) await userBot(env, u.message); }
        return text('ok');
      }
      const m = await req.json();
      if (pathname === '/admin/api') return await adminApi(env, req, m);
      if (pathname === '/sync') { await init(env); return json({ ok: true, grant: await sync(env, m) }); }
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
