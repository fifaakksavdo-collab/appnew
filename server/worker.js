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
  // Foydalanuvchi botida ortiqcha menyu va buyruqlar qolmaydi: faqat pastdagi bitta tugma
  try {
    const token = env.USER_BOT_TOKEN || env.BOT_TOKEN;
    for (const type of ['default', 'all_private_chats']) await tg(env, 'deleteMyCommands', { scope: { type } }, token);
    await tg(env, 'setChatMenuButton', { menu_button: { type: 'default' } }, token);
  } catch (_) { /* /setup baribir davom etadi */ }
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
// Pastda doim turadigan yagona tugma
const APK_BTN = { keyboard: [[{ text: '📥 Ilovani yuklab olish' }], [{ text: '🔍 Kuzatuvlar' }, { text: '🎬 Video qo‘llanma' }], [{ text: '❓ Yordam' }, { text: '💬 Aloqa' }]], resize_keyboard: true, is_persistent: true };
// Menyu tugmasi matni ("Ilovani yuklab olish"), buyruq (/apk) yoki inline tugma
const wantsApk = t => String(t || '').length < 60 && /^\/(apk|yuklash|yuklab\w*|download|ilova)(@\w+)?$|yukla(b|sh)/i.test(String(t || '').trim());
async function apk(env, u, token = env.USER_BOT_TOKEN || env.BOT_TOKEN) {
  const post = u.channel_post, q = u.callback_query, m = u.message;
  const press = /apk|yukla|download/i.test(q?.data || '');
  const typed = m?.chat?.type === 'private' && !m.reply_to_message && wantsApk(m.text);
  // Siz (CHAT_ID) APK faylni foydalanuvchi botiga yuborsangiz yoki forward qilsangiz ham saqlanadi
  const own = token === (env.USER_BOT_TOKEN || env.BOT_TOKEN) && m?.chat?.type === 'private'
    && String(m.from?.id) === String(env.CHAT_ID).trim() && /\.apk$/i.test(m.document?.file_name || '');
  if (!post && !press && !typed && !own) return false;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS apk (id INTEGER PRIMARY KEY, chat TEXT, msg INTEGER)').run();
  if (own) {
    await env.DB.prepare('INSERT OR REPLACE INTO apk (id, chat, msg) VALUES (1, ?, ?)').bind(String(m.chat.id), m.message_id).run();
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: '✅ Yangi APK saqlandi: ' + m.document.file_name, reply_markup: APK_BTN }, token);
    return true;
  }
  if (post) {
    if (!/\.apk$/i.test(post.document?.file_name || '')) return true;
    // Faqat siz admin bo‘lgan kanaldan qabul qilinadi (begona APK tarqalmasin)
    const me = await tg(env, 'getChatMember', { chat_id: post.chat.id, user_id: Number(env.CHAT_ID) }, token).catch(() => null);
    if (!['creator', 'administrator'].includes(me?.result?.status)) return true;
    await env.DB.prepare('INSERT OR REPLACE INTO apk (id, chat, msg) VALUES (1, ?, ?)').bind(String(post.chat.id), post.message_id).run();
    await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: '✅ Yangi APK saqlandi: ' + post.document.file_name }).catch(() => {});
    return true;
  }
  if (q) await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }, token).catch(() => {});
  const row = await env.DB.prepare('SELECT chat, msg FROM apk WHERE id = 1').first();
  const chat_id = q ? q.message.chat.id : m.chat.id;
  try {
    if (!row) throw new Error('APK yo‘q');
    // copyMessage faylni tagidagi matni bilan yuboradi
    await tg(env, 'copyMessage', { chat_id, from_chat_id: row.chat, message_id: row.msg, reply_markup: APK_BTN }, token);
  } catch (e) {
    // Sababi admin botga yoziladi
    await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: '⚠️ APK yuborilmadi: ' + e.message + '\nBot kanalda admin ekanini tekshiring va APK ni qayta tashlang.' }).catch(() => {});
    await tg(env, 'sendMessage', { chat_id, text: '⏳ Ilova hozircha tayyor emas. Birozdan so‘ng urinib ko‘ring.' }, token).catch(() => {});
  }
  return true;
}
// ===== Video qo‘llanma =====
const VIDEOS = ['Eticket akkaunt ulash', 'Kuzatuv yaratish', 'Yo‘lovchi qo‘shish', 'Obuna sotib olish', 'PDF chiptani yuklab olish', 'Murojaat yo‘llash'];
const vidInit = env => env.DB.prepare('CREATE TABLE IF NOT EXISTS videos (n INTEGER PRIMARY KEY, file TEXT)').run();
// Admin botga: video + izohda raqam (1-6). /videolar — holat, /ochir 3 — o‘chirish
async function videoCommand(env, m) {
  if (!m || String(m.from?.id) !== String(env.CHAT_ID)) return false;
  const v = m.video || (/^video\//.test(m.document?.mime_type || '') ? m.document : null);
  const t = String((v ? m.caption : m.text) || '').trim();
  const del = !v && t.match(/^\/ochir\s+([1-6])$/i);
  if (!v && !del && !/^\/videolar$/i.test(t)) return false;
  const say = s => tg(env, 'sendMessage', { chat_id: m.chat.id, text: s });
  await vidInit(env);
  if (v) {
    if (!/^[1-6]$/.test(t)) await say('Videoni qayta yuboring va izohiga faqat raqam yozing (1-6):\n' + VIDEOS.map((x, i) => `${i + 1} — ${x}`).join('\n'));
    else if (v.file_size > 20 * 1024 * 1024) await say('⚠️ Video 20 MB dan katta. Siqib, qayta yuboring.');
    else {
      await env.DB.prepare('INSERT OR REPLACE INTO videos (n, file) VALUES (?, ?)').bind(+t, v.file_id).run();
      await say(`✅ ${t}-video saqlandi: ${VIDEOS[t - 1]}`);
    }
    return true;
  }
  if (del) await env.DB.prepare('DELETE FROM videos WHERE n = ?').bind(+del[1]).run();
  const has = (await env.DB.prepare('SELECT n FROM videos').all()).results.map(r => r.n);
  await say(VIDEOS.map((x, i) => `${has.includes(i + 1) ? '✅' : '⬜'} ${i + 1} — ${x}`).join('\n'));
  return true;
}
async function videoFile(env, req, n) {
  await vidInit(env);
  const r = await env.DB.prepare('SELECT file FROM videos WHERE n = ?').bind(+n).first();
  if (!r) return text('Topilmadi', 404);
  const f = (await tg(env, 'getFile', { file_id: r.file })).result;
  if (!f) return text('Fayl olinmadi', 502);
  const range = req.headers.get('Range');
  const res = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${f.file_path}`, range ? { headers: { Range: range } } : {});
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  for (const k of ['Content-Length', 'Content-Range']) if (res.headers.get(k)) headers[k] = res.headers.get(k);
  return new Response(res.body, { status: res.status, headers });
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
// ===== Chat =====
const chatInit = env => env.DB.prepare('CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, who TEXT, text TEXT, file TEXT, name TEXT, created INTEGER)').run();
async function addChat(env, key, who, text, file, name) {
  await chatInit(env);
  await env.DB.prepare('INSERT INTO chat (key, who, text, file, name, created) VALUES (?, ?, ?, ?, ?, ?)').bind(key, who, text || '', file || '', name || '', Date.now()).run();
}
const chatList = async (env, key) => { await chatInit(env); return (await env.DB.prepare('SELECT id, who, text, name, created FROM (SELECT * FROM chat WHERE key = ? ORDER BY id DESC LIMIT 100) ORDER BY id').bind(key).all()).results; };
async function chatFile(env, key, id) {
  const r = isKey(key) && await env.DB.prepare('SELECT file, name FROM chat WHERE id = ? AND key = ?').bind(+id, key).first();
  if (!r?.file) return text('Topilmadi', 404);
  const f = (await tg(env, 'getFile', { file_id: r.file })).result;
  const res = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${f.file_path}`);
  const ext = r.name.split('.').pop().toLowerCase();
  return new Response(res.body, { headers: { 'Content-Type': { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' } });
}
// ===== Obuna va menyu =====
const channel = env => env.CHANNEL || env.APK_CHANNEL;
async function gate(env, u) {
  const q = u.callback_query, m = q ? q.message : u.message, token = env.USER_BOT_TOKEN;
  if (!m || m.chat.type !== 'private') return false;
  const say = (t, extra = {}) => tg(env, 'sendMessage', { chat_id: m.chat.id, text: t, ...extra }, token);
  const t = String(u.message?.text || '');
  const key = t.match(/^(?:\/start(?:@\w+)?\s+)?([a-f0-9]{32})$/i)?.[1]?.toLowerCase();
  await init(env);
  if (key) await env.DB.prepare('INSERT OR REPLACE INTO users (key, chat) VALUES (?, ?)').bind(key, String(m.chat.id)).run();
  if (q) await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }, token).catch(() => {});
  // Ikkala kanalga ham obuna majburiy. Egasi tekshirilmaydi
  const need = [[channel(env), '📢 Asosiy kanal'], [env.BOOK_CHANNEL, '🎫 Bronlar kanali']].filter(x => x[0]);
  if (need.length && String(m.chat.id) !== String(env.CHAT_ID)) {
    const no = [];
    for (const [id, title] of need) {
      const r = await tg(env, 'getChatMember', { chat_id: id, user_id: (q || u.message).from.id }, token).catch(() => null);
      if (!['creator', 'administrator', 'member'].includes(r?.result?.status)) no.push([{ text: title, url: 'https://t.me/' + String(id).replace('@', '') }]);
    }
    if (no.length) {
      await say('Botdan foydalanish uchun quyidagi kanallarga obuna bo‘ling, so‘ng tasdiqlang.', { reply_markup: { inline_keyboard: [...no, [{ text: '✅ Obunani tasdiqlash', callback_data: 'sub' }]] } });
      return true;
    }
  }
  const menu = { reply_markup: APK_BTN };
  if (q?.data === 'sub' || key || t.startsWith('/start')) await say(key ? '✅ Bot ilovaga ulandi. Bo‘limni tanlang.' : '✅ Xush kelibsiz! Bo‘limni tanlang.', menu);
  else if (/Kuzatuvlar/.test(t)) {
    const d = await env.DB.prepare('SELECT d.data FROM devices d JOIN users u ON u.key = d.key WHERE u.chat = ? ORDER BY d.seen DESC').bind(String(m.chat.id)).first();
    const w = JSON.parse(d?.data || '{}').watches?.filter(x => x.active) || [];
    await say(w.length ? w.map(x => `🔍 ${x.from} → ${x.to}\n📅 ${x.date} · tekshiruv: ${x.total}`).join('\n\n') : 'Faol kuzatuv yo‘q. Ilovada yoqing.', menu);
  } else if (/Video/.test(t)) await say(env.VIDEO_URL || 'Video qo‘llanma tez orada qo‘shiladi.', menu);
  else if (/Yordam/.test(t)) await say('1) Ilovani yuklab oling.\n2) Profil → Bot va murojaat → Botni ulash.\n3) Eticket akkauntiga kiring va kuzatuv yoqing.\n4) Joy band qilinsa, shu yerga xabar keladi: ilovada to‘lang.\n\n/maxfiy — bronlaringizni kanalda ko‘rsatmaslik yoki qayta yoqish.', menu);
  else if (/Aloqa/.test(t)) await say('Murojaat ilovadan yuboriladi:\nProfil → Bot va murojaat → Murojaat yuborish.\nJavob ilovadagi chatga va shu botga keladi.', menu);
  else if (t === '/maxfiy') {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS hidden (chat TEXT PRIMARY KEY)').run();
    const r = await env.DB.prepare('DELETE FROM hidden WHERE chat = ?').bind(String(m.chat.id)).run();
    if (!r.meta.changes) await env.DB.prepare('INSERT INTO hidden (chat) VALUES (?)').bind(String(m.chat.id)).run();
    await say(r.meta.changes ? 'Bronlaringiz kanalda ko‘rsatiladi.' : 'Bronlaringiz kanalda ko‘rsatilmaydi.', menu);
  } else return false;
  return true;
}
async function toChannel(env, key, t) {
  const to = env.BOOK_CHANNEL || channel(env);
  if (!to) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS hidden (chat TEXT PRIMARY KEY)').run();
  const chat = await chatOf(env, key);
  if (chat && await env.DB.prepare('SELECT chat FROM hidden WHERE chat = ?').bind(chat).first()) return;
  const p = String(t.names || '').split(',')[0].trim().split(/\s+/), name = clean(p[1] || p[0] || 'Yo‘lovchi', 30);
  const head = t.secs ? `⚡ <b>ChiptaBron bosh biletni ${clean(t.secs, 6)} soniyada ushladi!</b> 🚀` : '⚡ <b>ChiptaBron bosh biletni ushladi!</b> 🚀';
  const esc = v => clean(v || '-').replace(/&/g, '&amp;');
  const body = [head, LINE, `🚉 <b>${esc(t.route)}</b>`, `📅 Sana: ${esc(t.date)} ${clean(t.time || '')}`, `🚆 Poyezd: ${esc(t.train)}`, `🚃 Vagon: ${esc(t.car)}`, `💺 Joy: ${esc(t.seats)}`, priceLine(t), Number(t.disc) > 0 ? `🎓 Talaba chegirmasi: ${clean(t.disc, 2)} yo‘lovchi` : null, `👤 Yo‘lovchi: ${esc(name)}`, LINE, '🎫 Siz ham ChiptaBron bilan joy band qiling!'].filter(Boolean).join('\n');
  // Xato bo‘lsa admin botga sababi yoziladi
  await tg(env, 'sendMessage', { chat_id: to, text: body, parse_mode: 'HTML' }, env.USER_BOT_TOKEN)
    .catch(e => tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: '⚠️ Kanalga bron xabari yuborilmadi: ' + e.message }).catch(() => {}));
}
const PAY_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:18px system-ui;text-align:center;padding:60px 20px"><p>To‘lov oynasi ilovada ochiladi</p><a style="display:inline-block;background:#0A34A8;color:#fff;padding:16px 28px;border-radius:14px;text-decoration:none" href="intent://pay#Intent;scheme=chiptabron;S.browser_fallback_url=about%3Ablank;end">Ilovada to‘lash</a>`;
async function ticket(env, m) {
  const body = clean(m.text, 1000).trim();
  const file = m.file?.data ? m.file : null;
  if (!KIND[m.kind] || (!file && body.length < 2)) throw new Error('Murojaat matni yoki turi noto‘g‘ri');
  if (!(await chatOf(env, m.key))) throw new Error('Javob olish uchun avval Telegram botni ulang');
  const sent = await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: `📩 Yangi murojaat\n${LINE}\n📌 Turi: ${KIND[m.kind]}\n📱 Qurilma ID: ${clean(m.dev || '-', 8)}${contact(m)}\n\n📝 ${body}\n${LINE}\n↪️ Javob berish uchun shu xabarga “Reply” qiling.` });
  let fileId = '', fileName = '';
  if (file) {
    if (file.data.length > 7e6 || !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) throw new Error('Faqat 5 MB gacha rasm yoki PDF');
    fileName = clean(file.name, 80) || 'fayl';
    const f = new FormData(); f.append('chat_id', env.CHAT_ID); f.append('reply_to_message_id', String(sent.result.message_id));
    f.append('document', new Blob([Uint8Array.from(atob(file.data), c => c.charCodeAt(0))], { type: file.type }), fileName);
    const d = (await tg(env, 'sendDocument', f)).result;
    fileId = d.document.file_id;
    await env.DB.prepare('INSERT OR REPLACE INTO tickets (msg, key) VALUES (?, ?)').bind(d.message_id, m.key).run();
  }
  await init(env);
  await addChat(env, m.key, 'u', body, fileId, fileName);
  await env.DB.prepare('INSERT INTO msgs (dev, key, kind, text, created) VALUES (?, ?, ?, ?, ?)').bind(clean(m.dev, 8), m.key, m.kind, body, Date.now()).run();
  await env.DB.prepare('INSERT OR REPLACE INTO tickets (msg, key) VALUES (?, ?)').bind(sent.result.message_id, m.key).run();
  await toUser(env, m.key, `📨✅ Murojaatingiz qabul qilindi!\n📌 ${KIND[m.kind]}\n\n⏳ Javobni shu yerda kuting 💙`);
}
async function adminReply(env, msg) {
  if (!msg || String(msg.chat?.id) !== String(env.CHAT_ID).trim() || !msg.reply_to_message) return;
  const row = await env.DB.prepare('SELECT key FROM tickets WHERE msg = ?').bind(msg.reply_to_message.message_id).first();
  if (!row) return;
  const media = msg.document || msg.photo?.at(-1);
  if (media) {
    await addChat(env, row.key, 'a', msg.caption, media.file_id, msg.document?.file_name || 'rasm.jpg');
    await toUser(env, row.key, '💬👨‍💻 Murojaatingizga javob keldi!\n\n' + (msg.caption || 'Sizga fayl yuborildi. Ilovadagi chatda oching.'));
    return;
  }
  if (msg.text) await addChat(env, row.key, 'a', msg.text);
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
  try { await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: `💰 To‘lovni tekshiring\n━━━━━━━━━━━━━━\n⭐ Tarif: ${m.plan === 'pro' ? 'Pro' : 'Plus'}\n💵 Summa: ${PRICE[m.plan]} so‘m (foydalanuvchi “To‘ladim” bosdi)\n📱 Qurilma ID: ${m.dev}\n🖥 Server: ${env.HOST} #${id.slice(0, 6)}${contact(m)}\n\n🔎 Kartangizga pul tushganini bank ilovasida ko‘rgach ruxsat bering.`, reply_markup: { inline_keyboard: [[{ text: '✅ Obunaga ruxsat berish', callback_data: 'ok:' + id }, { text: '❌ Rad etish', callback_data: 'no:' + id }]] } }); }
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
async function errorShot(env, m) {
  await init(env);
  // Faqat ro‘yxatdagi qurilmadan qabul qilinadi
  if (!isKey(m.key) || !(await env.DB.prepare('SELECT dev FROM devices WHERE dev = ? AND key = ?').bind(String(m.dev), m.key).first())) return;
  const chat = await chatOf(env, m.key);
  let p = {};
  try { p = JSON.parse((await env.DB.prepare('SELECT data FROM profiles WHERE chat = ?').bind(chat || '').first())?.data || '{}'); } catch (_) { /* profil hali yo‘q */ }
  const caption = [`⚠️ Bron xatosi`, `👤 ${clean(p.name || 'Noma’lum', 60)}${p.username ? ' @' + clean(p.username, 40) : ''}`, `📱 Qurilma: ${clean(m.dev, 8)}, versiya: ${clean(m.build, 10)}`, `🚉 ${clean(m.route, 80)} ${clean(m.date, 12)}`, `🚃 ${clean(m.cls || 'istalgan', 12)}, ${clean(m.n, 3)} yo‘lovchi`, `❗ ${clean(m.text, 300)}`].join('\n');
  if (typeof m.img !== 'string' || !m.img || m.img.length > 5e6) {
    await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: caption + '\n(surat olinmadi)' });
    return;
  }
  const f = new FormData();
  f.append('chat_id', env.CHAT_ID);
  f.append('caption', caption);
  f.append('photo', new Blob([Uint8Array.from(atob(m.img.replace(/\s/g, '')), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 'xato.jpg');
  await tg(env, 'sendPhoto', f);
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
    await toUser(env, m.key, html(`${message}\n${LINE}\n⏰ To‘lov uchun taxminan 12 daqiqa bor!`), { ...extra, reply_markup: { inline_keyboard: [[{ text: '💳 Ilovada to‘lash', url: env.ORIGIN + '/pay' }]] } });
    await toChannel(env, m.key, t);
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
  const d = { relog: +m.relog || 0, build: clean(m.build, 20), lastWhy: clean(m.lastWhy, 200), tickets, linked: !!m.linked, saved: !!m.saved, plan: clean(m.plan, 5), used: +m.used || 0, seats: +m.seats || 0, until: +m.until || 0,
    watches: (Array.isArray(m.watches) ? m.watches : []).slice(0, 20).map(w => ({ kind: clean(w.kind, 20), cls: clean(w.cls, 12), berth: clean(w.berth, 8), max: +w.max || 0, ref: +w.ref || 15, auto: !!w.auto, split: !!w.split, part: !!w.part, since: +w.since || 0, lastAt: +w.lastAt || 0, ok: +w.ok || 0, live: !!w.live, from: clean(w.from, 40), to: clean(w.to, 40), date: clean(w.date, 10), train: clean(w.train, 20), n: +w.n || 1, book: !!w.book, active: !!w.active, total: +w.total || 0, err: +w.err || 0, ok: +w.ok || 0, live: !!w.live })) };
  const prev = await env.DB.prepare('SELECT data FROM devices WHERE dev = ?').bind(m.dev).first();
  d.linkedAt = d.linked ? Date.now() : (JSON.parse(prev?.data || '{}').linkedAt || 0);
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
    await addChat(env, t.key, 'a', body);
    await env.DB.prepare('UPDATE msgs SET reply = ? WHERE id = ?').bind(body, +m.id).run();
  }
  if (m.do === 'threads' || m.do === 'thread' || m.do === 'send') {
    await chatInit(env);
    if (m.do === 'send' && isKey(m.key) && clean(m.text, 3000).trim()) {
      await addChat(env, m.key, 'a', clean(m.text, 3000).trim());
      await toUser(env, m.key, '💬👨‍💻 Murojaatingizga javob keldi!\n\n' + clean(m.text, 3000));
    }
    if (m.do === 'threads') return json({ threads: await all('SELECT c.key, c.text, c.name, c.who, d.dev FROM chat c LEFT JOIN devices d ON d.key = c.key WHERE c.id IN (SELECT MAX(id) FROM chat GROUP BY key) ORDER BY c.id DESC') });
    return json({ list: await chatList(env, String(m.key)) });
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
// ===== To‘lov kartasi: admin botda /karta 8600123412341234 Ism Familiya =====
const cardTable = env => env.DB.prepare('CREATE TABLE IF NOT EXISTS pay_card (id INTEGER PRIMARY KEY, card TEXT, name TEXT)').run();
async function getCard(env) {
  await cardTable(env);
  return (await env.DB.prepare('SELECT card, name FROM pay_card WHERE id = 1').first()) || {};
}
async function cardCommand(env, msg) {
  if (!msg || String(msg.chat?.id) !== String(env.CHAT_ID) || !/^\/karta(@\w+)?(\s|$)/.test(msg.text || '')) return false;
  const parts = msg.text.trim().split(/\s+/).slice(1);
  let card = '';
  while (parts.length && /^\d+$/.test(parts[0]) && card.length < 16) card += parts.shift();
  const name = clean(parts.join(' '), 60);
  let reply;
  if (/^\d{16}$/.test(card) && name) {
    await cardTable(env);
    await env.DB.prepare('INSERT OR REPLACE INTO pay_card (id, card, name) VALUES (1, ?, ?)').bind(card, name).run();
    reply = `✅ Karta yangilandi: •••• ${card.slice(-4)}, ${name}`;
  } else {
    const c = await getCard(env);
    reply = (c.card ? `Hozirgi karta: •••• ${c.card.slice(-4)}, ${c.name}\n` : 'Karta hali kiritilmagan.\n') + 'O‘zgartirish: /karta 8600123412341234 Ism Familiya';
  }
  await tg(env, 'sendMessage', { chat_id: env.CHAT_ID, text: reply });
  return true;
}
// ===== Bepul avto-bron: bitta pasportga bitta va bitta qurilmaga bitta =====
async function freeLimit(env, { dev, doc, use }) {
  const d = String(doc || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!dev || d.length < 7) return { ok: false };
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS free_used (h TEXT PRIMARY KEY)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS free_salt (id INTEGER PRIMARY KEY, salt TEXT)').run();
  await env.DB.prepare('INSERT OR IGNORE INTO free_salt (id, salt) VALUES (1, ?)').bind(crypto.randomUUID()).run();
  const { salt } = await env.DB.prepare('SELECT salt FROM free_salt WHERE id = 1').first();
  const hash = async v => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + v)));
  const keys = [await hash('dev:' + dev), await hash('doc:' + d)];
  if (use) {
    for (const k of keys) await env.DB.prepare('INSERT OR IGNORE INTO free_used (h) VALUES (?)').bind(k).run();
    return { ok: true };
  }
  const row = await env.DB.prepare('SELECT h FROM free_used WHERE h IN (?, ?)').bind(...keys).first();
  return { ok: !row, used: !!row };
}
const OLD = {
  async fetch(req, env) {
    const { pathname, origin, host } = new URL(req.url);
    env = { ...env, HOST: host, ORIGIN: origin };
    // Nusxalashda qo‘shilib qolgan bo‘shliqlar tokenni buzmasin
    for (const n of ['BOT_TOKEN', 'USER_BOT_TOKEN', 'CHAT_ID']) if (env[n]) env[n] = String(env[n]).trim();
    try {
      if (req.method === 'GET' && pathname === '/admin') return new Response(ADMIN_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });
      if (req.method === 'GET' && pathname === '/pay') return new Response(PAY_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      if (req.method === 'GET' && pathname === '/chatfile') { const q = new URL(req.url).searchParams; return await chatFile(env, q.get('key'), q.get('id')); }
      if (req.method === 'GET' && pathname === '/card') return env.DB ? json(await getCard(env)) : json({});
      if (req.method === 'GET' && pathname === '/video' && env.DB) return await videoFile(env, req, new URL(req.url).searchParams.get('n'));
      if (req.method === 'GET') return pathname === '/setup' ? await setup(env, origin) : text('Ishlayapti');
      if (req.method !== 'POST') return text('Method not allowed', 405);
      if (+req.headers.get('content-length') > MAX_BODY) return text('So‘rov juda katta', 413);
      if (pathname !== '/telegram' && pathname !== '/userbot' && limited(req.headers.get('CF-Connecting-IP') || 'unknown')) return json({ error: 'Juda ko‘p so‘rov. Keyinroq urinib ko‘ring.' }, 429);
      if (!env.DB || !env.BOT_TOKEN || !env.CHAT_ID) return json({ error: 'Server sozlamalari to‘liq emas' }, 500);
      if (pathname === '/telegram') {
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await secret(env)) return text('', 403);
        const u = await req.json();
        if (await videoCommand(env, u.message)) return text('ok');
        if (await cardCommand(env, u.message)) return text('ok');
        if ((sameBot(env) || u.channel_post || u.message || u.callback_query?.data === 'apk') && await apk(env, u, env.BOT_TOKEN)) return text('ok');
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
        if (env.USER_BOT_TOKEN) { const u = await req.json(); if (!(await gate(env, u)) && !(await apk(env, u))) await userBot(env, u.message); }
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
      if (pathname === '/chat') return json({ list: isKey(m.key) ? await chatList(env, m.key) : [] });
      if (pathname === '/ticket') { await ticket(env, m); return json({ ok: true }); }
      if (pathname === '/order') {
        // Webhook uzilgan bo‘lsa, o‘zi qayta ulanadi
        await init(env); await hook(env, origin).catch(() => {});
        return json(await order(env, m));
      }
      if (pathname === '/free') return json(await freeLimit(env, m));
      if (pathname === '/redeem') return json(await redeem(env, m));
      if (pathname === '/status') {
        if (!/^[a-f0-9]{32}$/.test(String(m.id || ''))) return json({ status: 'none' });
        const o = await env.DB.prepare('SELECT status, code FROM orders WHERE id = ?').bind(String(m.id)).first(); return json(o || { status: 'none' });
      }
      if (pathname === '/shot') { await errorShot(env, m); return json({ ok: true }); }
      if (pathname === '/report') { await report(env, m.data || m); return json({ ok: true }); }
      return text('Not found', 404);
    } catch (e) { return json({ error: clean(e.message || 'So‘rov noto‘g‘ri', 240) }, 400); }
  }
};

// ===== YANGI ADMIN PANEL (worker.js oxiriga qo‘yiladi) =====
// Admin javoblari botda alohida sarlavha bilan boradi
const toUserPlain = toUser;
toUser = async (env, key, message, extra = {}) => {
  const reply = message.startsWith('💬👨‍💻');
  if (!reply && !env.FROM_ADMIN) return toUserPlain(env, key, message, extra);
  const body = message.replace(/^💬👨‍💻 Murojaatingizga javob keldi!\n+(━+\n)?/, '').replace(/\n━+\n🤝[^\n]*$/, '');
  const safe = body.slice(0, 3500).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return toUserPlain(env, key, `🛡 <b>ChiptaBron Administratori</b>\n${LINE}\n${reply ? '<i>Murojaatingizga javob:</i>\n\n' : ''}${safe}\n${LINE}\n🤝 Savol qolsa, ilovadan yozing.`, { ...extra, parse_mode: 'HTML' });
};

const PANEL_HTML = `<!doctype html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChiptaBron admin</title>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700;800&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--a:#2457F5;--b:#7B3FF2;--y1:#FFC531;--bg:#F3F5FF;--c:#fff;--soft:#ECEFFF;--t:#141B3C;--m:#545E86;--l:#DCE1F7;--g:#067A4B;--gb:#D5F7E5;--r:#C4222E;--rb:#FFE3E6;--y:#8A5300;--yb:#FFF0CC}
@media(prefers-color-scheme:dark){:root{--bg:#0D1220;--c:#171E33;--soft:#222B47;--t:#EDF0FF;--m:#9DA7CC;--l:#2A3454;--g:#5BE3A3;--gb:#10382A;--r:#FF8A93;--rb:#431B22;--y:#FFD372;--yb:#41320F}}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--t)}
button,input,select,textarea{font:inherit;color:var(--t);background:var(--c);border:1px solid var(--l);border-radius:12px;padding:10px 14px}button{cursor:pointer;font-weight:600}:focus-visible{outline:3px solid var(--y1);outline-offset:2px}
button.pri{border:0;color:#fff;background:linear-gradient(120deg,var(--a),var(--b))}button.no{color:var(--r)}input,textarea{width:100%}textarea{margin-bottom:8px}h2{margin:0 0 16px;font-size:26px}h3{margin:22px 0 10px;font-size:17px}
#app{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}nav{background:linear-gradient(165deg,var(--a),var(--b));padding:18px 12px;display:flex;flex-direction:column;gap:6px;position:sticky;top:0;height:100vh}
nav b,#login b{display:flex;align-items:center;gap:10px;font-size:18px}nav b{color:#fff;padding:0 6px 14px}nav img{width:42px;height:42px;border-radius:12px}nav button{background:none;border:0;color:#fff;text-align:left;white-space:nowrap}nav button.on{background:#fff;color:#2457F5}
main{padding:24px}.box{background:var(--c);border:1px solid var(--l);border-radius:16px;padding:16px;margin:10px 0;overflow-wrap:anywhere}.bar{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.bar button.on{background:var(--t);color:var(--c)}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}.stats div{background:var(--c);border:1px solid var(--l);border-radius:16px;padding:14px;color:var(--m)}.stats b{display:block;font-size:28px;color:var(--t)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}.card{display:block;width:100%;text-align:left;font-weight:400;border-radius:18px;padding:16px}.card:hover{border-color:var(--a)}
.who{display:flex;gap:12px;align-items:center;min-width:0;overflow-wrap:anywhere}.av{width:46px;height:46px;border-radius:50%;background:linear-gradient(135deg,var(--a),var(--b));color:#fff;display:grid;place-items:center;object-fit:cover;flex:none;font-weight:800}.big .av{width:72px;height:72px;font-size:28px}.big h2{margin:0}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 8px}.ok,.no,.wait{white-space:nowrap;display:inline-block;padding:2px 10px;border-radius:99px;font-size:12px;font-weight:700}.ok{color:var(--g);background:var(--gb)}.no{color:var(--r);background:var(--rb)}.wait{color:var(--y);background:var(--yb)}button.no{background:var(--rb)}
.m{color:var(--m);font-size:13px}.meter{height:6px;border-radius:9px;background:var(--soft);margin:6px 0;overflow:hidden}.meter i{display:block;height:100%;background:var(--y1)}
dl{display:grid;grid-template-columns:140px minmax(0,1fr);gap:8px 10px;margin:0}dt{color:var(--m)}dd{margin:0;overflow-wrap:anywhere}
#dr{position:fixed;inset:0 0 0 auto;width:min(560px,100%);background:var(--bg);box-shadow:-20px 0 60px #0006;overflow:auto;padding:18px;z-index:3}
#login{max-width:340px;margin:16vh auto;display:grid;gap:12px;padding:24px}#login b{flex-direction:column}#login img{width:80px;height:80px;border-radius:20px}
@media(max-width:760px){#app{display:block}nav{flex-direction:row;height:auto;overflow-x:auto;padding:8px;z-index:2}nav b{padding:0}nav b span{display:none}main{padding:14px}}
.tw{background:var(--c);border:1px solid var(--l);border-radius:16px;overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:12px;border-bottom:1px solid var(--l);vertical-align:top}th{color:var(--m);font-size:13px;background:var(--soft)}tbody tr{cursor:pointer}tbody tr:hover{background:var(--soft)}tbody tr:last-child td{border-bottom:0}
@media(max-width:1100px){thead{display:none}table,tbody,tr,td{display:block}tr{border-bottom:6px solid var(--bg);padding:6px 0}tr td{border:0;padding:6px 14px}td[data-l]{display:grid;grid-template-columns:110px minmax(0,1fr);gap:8px}td[data-l]::before{content:attr(data-l);color:var(--m);font-size:13px}}
nav{background:#141B3C;overflow-y:auto;gap:2px;padding:16px 10px}nav button{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;font-weight:500;color:#C9D0F5;white-space:nowrap}nav button.on{background:linear-gradient(120deg,var(--a),var(--b));color:#fff}nav h4{margin:14px 12px 4px;font-size:12px;color:#FFC531;border-top:1px solid #ffffff1f;padding-top:10px}nav h4:empty{margin:8px 0;padding:0}nav i{font-style:normal;font-size:12px;background:#ffffff26;border-radius:99px;padding:0 8px}
button.link{border:0;background:none;color:var(--a);padding:4px 0}
#dr{inset:0;width:auto;background:#0b1024b0;padding:24px}.sheet{max-width:1000px;margin:0 auto;background:var(--bg);border-radius:22px;padding:0 18px 18px}.sheet header{display:flex;gap:14px;align-items:center;margin:0 -18px 8px;padding:20px;border-radius:22px 22px 0 0;background:linear-gradient(120deg,#2457F5,#7B3FF2);color:#fff}.sheet header h2{margin:0}.sheet header button{margin-left:auto}.sheet header .av{width:64px;height:64px;border:3px solid #FFC531}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:0 12px;align-items:start}.sheet h3{margin:0 0 10px}.cols>section:not(.box){margin-top:14px}
@media(max-width:760px){nav{position:static;flex-direction:column;height:auto;max-height:45vh;overflow-y:auto}nav b span{display:inline}#dr{padding:0}.sheet{border-radius:0;min-height:100%}.sheet header{border-radius:0}}
#app{grid-template-columns:250px minmax(0,1fr)}nav{padding:12px 8px;gap:0}nav b{padding:0 8px 4px}nav b img{width:34px;height:34px}nav button{padding:4px 12px;font-size:14px;line-height:1.4;flex:none}nav h4{margin:7px 12px 2px;padding-top:6px}nav h4:empty{margin:2px 0}
main{padding:20px}h2 small{font-size:13px;font-weight:400;color:var(--m)}.stats button{text-align:left;font-weight:400;color:var(--m);border-radius:16px}.stats b{white-space:nowrap;font-size:24px}
td{font-size:14px}.dot{position:relative;flex:none}.dot::after{content:"";position:absolute;right:0;bottom:0;width:13px;height:13px;border-radius:50%;background:#8b93ad;border:2px solid var(--c)}.dot.on::after{background:#20c878}
</style>
<div id="login" class="box"><b><img alt="" src="data:image/png;base64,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">ChiptaBron admin</b><input id="pw" type="password" placeholder="Admin paroli"><button class="pri" data-a="login">Kirish</button></div>
<div id="app" hidden><nav id="nav"></nav><main><h2 id="h"></h2><input id="q" placeholder="Ism, username, Telegram ID yoki qurilma ID"><div id="out"></div></main></div><aside id="dr" hidden></aside>
<script>
let D,P='',tab=0,flt=0,sel='',off=0;
const $=i=>document.getElementById(i),e=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),T=t=>t?new Date(t).toLocaleString('ru-RU'):'—';
const B=(t,a,v,c)=>'<button class="'+(c||'')+'" data-a="'+a+'" data-v="'+e(v??'')+'">'+t+'</button>';
const box=h=>'<div class="box">'+h+'</div>',list=a=>a.join('')||'<p class="m">Hozircha yozuv yo‘q.</p>',S=(c,t)=>'<span class="'+c+'">'+t+'</span>';
const PL={free:'Bepul',plus:'Plus',pro:'Pro'},KD={pay:'To‘lov',idea:'Taklif',complaint:'Shikoyat',refund:'Qaytarish arizasi'},ST={wait:S('wait','Kutilmoqda'),ok:S('ok','Tasdiqlangan'),no:S('no','Rad etilgan')},SUM={plus:12900,pro:25900};
const money=n=>n.toLocaleString('ru-RU')+' so‘m';
const online=u=>Date.now()-u.seen<150000,sub=u=>u.plan&&u.plan!='free'&&(!u.until||(u.until<1e12?u.until*1000:u.until)>Date.now());
const name=u=>u.p.name||u.tg||'Qurilma '+u.dev;
const av=u=>u.p.photo?'<img class="av" alt="" src="'+e(u.p.photo)+'">':'<span class="av">'+e([...name(u)][0])+'</span>';
const method=u=>[u.tg?'Telegram':'',u.saved?'Login/parol':''].filter(Boolean).join(' + ')||(u.linked?'Google yoki boshqa (aniqlanmadi)':'Kirmagan');
const orders=u=>D.orders.filter(o=>o.dev==u.dev),paid=u=>orders(u).filter(o=>o.status=='ok').reduce((s,o)=>s+(SUM[o.plan]||0),0);
const pay=u=>{const o=orders(u)[0];return o?ST[o.status]:'<span class="m">To‘lov yo‘q</span>'};
const F=[['Hammasi',()=>1],['Onlayn',online],['Obunachi',sub],['To‘lov kutmoqda',u=>orders(u).some(o=>o.status=='wait')],['Bot ulanmagan',u=>!u.bot],['Akkaunt uzilgan',u=>!u.linked&&(u.saved||u.linkedAt)],['Akkaunt ulanmagan',u=>!u.linked&&!u.saved&&!u.linkedAt],['Kuzatuvi faol',u=>u.watches.some(w=>w.active)]];
const acc=u=>u.linked?S('ok','Akkaunt ulangan'):u.saved||u.linkedAt?S('wait','Akkaunt uzilgan'):S('no','Akkaunt ulanmagan');
const botS=u=>u.bot?S('ok','Bot ulangan'):S('no','Bot ulanmagan');
const ago=t=>{const m=Math.floor((Date.now()-t)/60000);return m<1?'hozirgina':m<60?m+' daqiqa oldin':m<1440?Math.floor(m/60)+' soat oldin':Math.floor(m/1440)+' kun oldin'};
const D_=t=>t?new Date(t<1e12?t*1000:t).toLocaleDateString('ru-RU'):'—';
const two=(a,b)=>a+'<div class="m">'+b+'</div>';
const cell=(l,h)=>'<td data-l="'+l+'"><div>'+h+'</div>';
const live=u=>{const w=u.watches.filter(w=>w.active)[0],t=u.tickets.find(t=>!t.paid);return [w?S(w.live?'ok':'wait',w.live?'Kuzatilyapti':'Kuzatuv boshlanmoqda')+' '+e(w.from)+' — '+e(w.to)+', '+e(w.date):'',t?S('no','To‘lanmagan chipta')+' '+e(t.route):''].filter(Boolean).join('<br>')||'<span class="m">Faol ish yo‘q</span>'};
const row=u=>{const O=orders(u),n=D.msgs.filter(m=>m.dev==u.dev&&!m.reply).length,dv=u.p.id?D.users.filter(x=>x.p.id==u.p.id).length:1;
return '<tr tabindex="0" data-a="user" data-v="'+e(u.dev)+'"><td class="first"><div class="who"><span class="dot'+(online(u)?' on':'')+'">'+av(u)+'</span><div><b>'+e(name(u))+'</b><div class="m">'+(u.p.username?'@'+e(u.p.username)+', ':'')+e(u.dev)+'</div>'+(dv>1?S('wait',dv+' ta qurilma'):'')+'</div></div>'
+cell('Holat',two(online(u)?S('ok','Onlayn'):ago(u.seen),acc(u)+' '+botS(u)))
+cell('Hozir nima qilyapti',live(u))
+cell('Obuna',two('<b>'+(PL[u.plan]||e(u.plan||'free'))+'</b> '+(+u.used||0)+' / '+(+u.seats||0),u.until?D_(u.until)+' gacha':''))
+cell('E’tibor',[orders(u).some(o=>o.status=='wait')?S('wait','To‘lov kutmoqda'):'',n?S('no',n+' javobsiz murojaat'):'',O.some(o=>o.status=='ok')?'<span class="m">To‘lagan: '+money(paid(u))+'</span>':''].filter(Boolean).join('<br>')||'<span class="m">—</span>')};
const table=a=>a.length?'<div class="tw"><table><thead><tr><th>Foydalanuvchi<th>Holat<th>Hozir nima qilyapti<th>Obuna<th>E’tibor</tr></thead><tbody>'+a.map(row).join('')+'</tbody></table></div>':list([]);
const order=o=>box('<b>'+(PL[o.plan]||e(o.plan))+', '+money(SUM[o.plan]||0)+'</b> '+ST[o.status]+'<div class="m">Qurilma '+e(o.dev)+', '+T(o.created)+'</div>'+(o.status=='wait'?'<div class="bar">'+B('Tasdiqlash','ok',o.id,'pri')+B('Rad etish','no',o.id)+'</div>':''));
const msg=m=>box('<b>'+e(KD[m.kind]||m.kind)+'</b> <span class="m">'+e(m.dev)+', '+T(m.created)+'</span><p>'+e(m.text)+'</p>'+(m.reply?'<p class="ok">Javob berilgan: '+e(m.reply)+'</p>':'')+'<div><textarea rows="2" placeholder="Javob yozing"></textarea>'+B('Javob yuborish','reply',m.id,'pri')+'</div>');
const watch=w=>box('<b>'+e(w.from)+' — '+e(w.to)+'</b><div>'+e(w.date)+', poyezd '+e(w.train||'istalgan')+', '+w.n+' joy, '+(w.book?'avto-bron':'faqat xabar')+'</div><div class="m">'+(w.active?(w.live?'Kuzatilyapti':'Boshlanmoqda'):'To‘xtatilgan')+', '+w.total+' tekshiruv, '+(+w.ok||0)+' yaxshi, '+w.err+' xato</div><div class="m">Vagon: '+e(w.cls||w.kind||'istalgan')+', o‘rin: '+e(w.berth=='low'?'pastki':w.berth?'tepa':'istalgan')+', narx: '+(w.max?money(w.max):'cheklanmagan')+', oraliq: '+(w.ref||15)+' s'+(w.auto?', o‘zi kiradi':'')+(w.split?', turli vagon':'')+(w.part?', alohida ham':'')+'<br>Yoqilgan: '+T(w.since||0)+', oxirgi tekshiruv: '+(w.lastAt?T(w.lastAt):'—')+'</div>');
const ticket=t=>box('<b>'+e(t.route)+'</b><div>'+e(t.date)+', poyezd '+e(t.train)+', vagon '+e(t.car||'—')+', joy '+e(t.seats||'—')+'</div><div>'+e(t.price||'—')+' '+(t.paid?S('ok','To‘langan'):S('no','To‘lanmagan'))+'</div>');
async function load(x){try{const r=await fetch('/admin/api',{method:'POST',headers:{'X-Admin':P},body:JSON.stringify(x||{})}),j=await r.json();if(!r.ok){alert(j.error);return}D=j;if(j.note)alert(j.note);$('login').hidden=true;$('app').hidden=false;draw();return true}catch(err){alert('Server javob bermadi. Qayta urinib ko‘ring.')}}
const P_=[['Boshqaruv','Umumiy ko‘rinish','home'],
['Foydalanuvchilar','Barcha foydalanuvchilar','u',0],['','Hozir onlayn','u',1],['','Obunachilar','u',2],['','Bot ulamaganlar','u',4],['','Akkaunti uzilganlar','u',5],['','Akkaunt ulamaganlar','u',6],
['Moliya','Kutilayotgan to‘lovlar','wait'],['','To‘lovlar tarixi','pays'],['','Sovg‘a kodlari','gift'],
['Faoliyat','Kuzatuvlar','watch'],['','Chiptalar','tick'],
['Aloqa','Javobsiz murojaatlar','open'],['','Barcha murojaatlar','msgs'],['','Ommaviy xabar','all']];
const count=x=>x[2]=='u'?D.users.filter(F[x[3]][1]).length:x[2]=='wait'?D.orders.filter(o=>o.status=='wait').length:x[2]=='open'?D.msgs.filter(m=>!m.reply).length:0;
const owner=(dev,h)=>{const u=D.users.find(u=>u.dev==dev);return '<div>'+(u?B(e(name(u))+', '+e(dev),'user',dev,'link'):'')+h+'</div>'};
function draw(){const U=D.users,x=P_[tab],k=x[2],q=$('q').value.toLowerCase(),wait=D.orders.filter(o=>o.status=='wait'),open=D.msgs.filter(m=>!m.reply);
$('nav').innerHTML='<b><img alt="" src="data:image/png;base64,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"><span>ChiptaBron</span></b>'+P_.map((s,i)=>(s[0]?'<h4>'+s[0]+'</h4>':'')+B('<span>'+s[1]+'</span>'+(count(s)?'<i>'+count(s)+'</i>':''),'tab',i,i==tab?'on':'')).join('')+'<h4></h4>'+B('Ma’lumotlarni yangilash','refresh');
$('h').innerHTML=x[1]+' <small>yangilandi '+new Date().toLocaleTimeString('ru-RU')+'</small>';$('q').hidden=k!='u';let h='';
if(k=='home'){const n=(t,v,i)=>'<button data-a="tab" data-v="'+i+'">'+t+'<b>'+v+'</b></button>';h='<div class="stats">'+n('Foydalanuvchilar',U.length,1)+n('Onlayn',U.filter(online).length,2)+n('Obunachilar',U.filter(sub).length,3)+n('Bot ulagan',U.filter(u=>u.bot).length,1)+n('Faol kuzatuv',U.reduce((s,u)=>s+u.watches.filter(w=>w.active).length,0),10)+n('Tushum',money(D.orders.filter(o=>o.status=='ok').reduce((s,o)=>s+(SUM[o.plan]||0),0)),8)+'</div><h3>Javob kutayotganlar</h3>'+list(wait.map(order).concat(open.map(msg)))+'<h3>So‘nggi faol foydalanuvchilar</h3>'+table(U.slice(0,8))}
if(k=='u')h=table(U.filter(u=>F[x[3]][1](u)&&[u.dev,name(u),u.tg,u.p.username,u.p.id].join(' ').toLowerCase().includes(q)));
if(k=='wait')h=list(wait.map(order));
if(k=='pays')h=list(D.orders.map(order));
if(k=='open')h=list(open.map(msg));
if(k=='msgs')h=list(D.msgs.map(msg));
if(k=='watch')h=list(U.flatMap(u=>u.watches.map(w=>owner(u.dev,watch(w)))));
if(k=='tick')h=list(U.flatMap(u=>u.tickets.map(t=>owner(u.dev,ticket(t)))));
if(k=='all')h=box('<b>Botni ulaganlarning hammasiga xabar</b><textarea id="bt" rows="5"></textarea>'+B('Hammaga yuborish','all','','pri'));
if(k=='gift')h=box('<b>Yangi sovg‘a kodi</b><div class="bar"><select id="gp"><option value="plus">Plus</option><option value="pro">Pro</option></select><input id="gu" type="number" min="1" max="100" value="1">'+B('Kod yaratish','gift','','pri')+'</div>')+list(D.gifts.map(g=>box('<b>'+e(g.code)+'</b> '+(PL[g.plan]||e(g.plan))+', qoldi: '+g.uses+' '+(g.uses>0?B('Bekor qilish','cancel',g.code):''))));
$('out').innerHTML=h;drawer()}
function drawer(){const u=D.users.find(u=>u.dev==sel);$('dr').hidden=!u;if(!u)return;
const M=D.msgs.filter(m=>m.dev==sel),O=orders(u),g=D.grants.find(g=>g.dev==sel),W=u.watches;
const sec=(t,a)=>'<section class="box"><h3>'+t+'</h3><dl>'+a.map(x=>'<dt>'+x[0]+'</dt><dd>'+x[1]+'</dd>').join('')+'</dl></section>';
const many=(t,a)=>'<section><h3>'+t+' ('+a.length+')</h3>'+list(a)+'</section>';
$('dr').innerHTML='<div class="sheet"><header>'+av(u)+'<div><h2>'+e(name(u))+'</h2><div>'+(online(u)?'Onlayn':'Oflayn, '+ago(u.seen))+'</div></div>'+B('Yopish','close')+'</header><div class="cols">'
+sec('Shaxsiy ma’lumotlar',[['Botdagi ismi',e(u.p.name||'—')],['Username',u.p.username?'<a href="https://t.me/'+e(u.p.username)+'" target="_blank" rel="noopener">@'+e(u.p.username)+'</a>':'—'],['Telegram ID',e(u.p.id||'—')],['Qurilma ID',e(u.dev)]])
+sec('Ulanish holati',[['Eticket akkaunti',acc(u)],['Bot',botS(u)],['Kirish usuli',method(u)],['Telegram orqali',e(u.tg||'—')],['Qayta kirishlar (sessiya tugagan)',+u.relog||0],['Ilova versiyasi',e(u.build||'—')],['Oxirgi bron bo‘lmagan sabab',e(u.lastWhy||'—')],['Oxirgi ulangan',T(u.linkedAt)],['Oxirgi faollik',T(u.seen)]])
+sec('Obuna va limit',[['Tarif',PL[u.plan]||e(u.plan)],['Holati',sub(u)?S('ok','Faol'):'Obuna yo‘q'],['Limit',(+u.used||0)+' / '+(+u.seats||0)+' joy'],['Muddat',D_(u.until)],['Admin bergan',g?(PL[g.plan]||e(g.plan))+', '+T(g.created):'—']])
+sec('Umumiy hisob',[['To‘lov holati',pay(u)],['Jami to‘lagan',money(paid(u))],['Chiptalar',u.tickets.length+' ta, '+u.tickets.filter(t=>t.paid).length+' to‘langan'],['Kuzatuvlar',W.filter(w=>w.active).length+' / '+W.length+' faol'],['Tekshiruvlar',W.reduce((s,w)=>s+(+w.total||0),0)+', xato '+W.reduce((s,w)=>s+(+w.err||0),0)]])
+'</div><section class="box"><h3>Amallar</h3><div class="bar">'+B('Plus berish (7 kun)','grant','plus','pri')+B('Pro berish (30 kun)','grant','pro','pri')+B('Ro‘yxatdan o‘chirish','del','','no')+'</div><textarea id="dt" rows="3" placeholder="Botga xabar yozing"></textarea>'+B('Xabar yuborish','msg','','pri')+'</section><div class="cols">'
+many('To‘lovlar',O.map(order))+many('Murojaatlar',M.map(msg))+many('Kuzatuvlar',W.map(watch))+many('Chiptalar',u.tickets.map(ticket))+'</div></div>'}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,v=b.dataset.v;
if(a=='login'){P=$('pw').value;load()}else if(a=='tab'){tab=+v;sel='';draw()}else if(a=='flt'){flt=+v;draw()}else if(a=='user'){sel=v;drawer();$('dr').scrollTop=0}else if(a=='close'){sel='';drawer()}else if(a=='refresh')load();
else if(a=='grant'){if(confirm(sel+' uchun '+v+' obuna berilsinmi?'))load({do:'grant',dev:sel,plan:v})}
else if(a=='ok'||a=='no'){if(confirm(a=='ok'?'To‘lov tasdiqlansinmi?':'To‘lov rad etilsinmi?'))load({do:'order',id:v,ok:a=='ok'})}
else if(a=='msg')load({do:'msg',dev:sel,text:$('dt').value});
else if(a=='reply')load({do:'reply',id:v,text:b.parentNode.querySelector('textarea').value});
else if(a=='all'){if(confirm('Hammaga yuborilsinmi?')){const t=$('bt').value;load({do:'all',text:t,from:off}).then(ok=>{if(!ok)return;off=D.note.includes('Davomi')?off+40:0;$('bt').value=off?t:''})}}
else if(a=='del'){if(confirm(sel+' o‘chirilsinmi? Ilova qayta ulansa, yana paydo bo‘ladi.')){const d=sel;sel='';load({do:'del',dev:d})}}
else if(a=='gift')load({do:'gift',plan:$('gp').value,uses:$('gu').value});
else if(a=='cancel'){if(confirm('Kod bekor qilinsinmi?'))load({do:'cancel',code:v})}});
document.addEventListener('keydown',ev=>{if(ev.key=='Enter'&&ev.target.dataset.a=='user')ev.target.click();if(ev.key=='Escape'&&D){sel='';drawer()}});
const cb=document.createElement('button');cb.textContent='💬 Chat';cb.className='pri';cb.style.cssText='position:fixed;right:18px;bottom:18px;z-index:4';
const cp=document.createElement('div');cp.className='box';cp.hidden=true;cp.style.cssText='position:fixed;inset:20px;z-index:5;margin:0;overflow:auto';document.body.append(cb,cp);
let ck='';const api=async x=>(await fetch('/admin/api',{method:'POST',headers:{'X-Admin':P},body:JSON.stringify(x)})).json();
async function chatShow(){if(cp.hidden||!D)return;const draft=$('ct')?.value||'';
if(!ck){const j=await api({do:'threads'});cp.innerHTML='<button data-c="x">Yopish</button>'+(j.threads||[]).map(t=>'<button class="card" data-c="'+e(t.key)+'"><b>'+e(t.dev||'?')+'</b><div>'+(t.who=='u'?'':'Siz: ')+e(t.text||t.name)+'</div></button>').join('');return}
const j=await api({do:'thread',key:ck});cp.innerHTML='<button data-c="back">‹ Orqaga</button>'+(j.list||[]).map(m=>'<div class="box"><b>'+(m.who=='a'?'Administrator':'Foydalanuvchi')+'</b><div>'+e(m.text)+'</div>'+(m.name?'<a target="_blank" href="/chatfile?key='+ck+'&id='+m.id+'">📎 '+e(m.name)+'</a>':'')+'</div>').join('')+'<textarea id="ct" rows="2"></textarea><button class="pri" data-c="send">Yuborish</button>';$('ct').value=draft}
cb.onclick=()=>{cp.hidden=false;ck='';chatShow()};
cp.onclick=async ev=>{const c=ev.target.closest('[data-c]')?.dataset.c;if(!c)return;if(c=='x'){cp.hidden=true;return}if(c=='send'){await api({do:'send',key:ck,text:$('ct').value});$('ct').value=''}else ck=c=='back'?'':c;chatShow()};
setInterval(()=>{if(ck&&!$('ct')?.value)chatShow()},5000);
$('q').oninput=draw;$('pw').onkeydown=x=>{if(x.key=='Enter'){P=$('pw').value;load()}};
setInterval(()=>{if(D&&$('dr').hidden&&P_[tab][2]!='all'&&P_[tab][2]!='gift'&&P_[tab][2]!='open'&&P_[tab][2]!='msgs'&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName))if([...document.querySelectorAll('textarea')].every(t=>!t.value))load()},15000);
</script>
`;
async function panelTables(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS logins (key TEXT PRIMARY KEY, tg TEXT)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS profiles (chat TEXT PRIMARY KEY, data TEXT, at INTEGER)').run();
}
// Botni ulaganlarning Telegram ismi, username va rasmi. Har safar 10 tadan, kuniga bir yangilanadi
async function panelProfiles(env) {
  const token = String(env.USER_BOT_TOKEN || '').trim();
  if (!token) return;
  const rows = (await env.DB.prepare('SELECT DISTINCT u.chat FROM users u LEFT JOIN profiles p ON p.chat = u.chat WHERE p.chat IS NULL OR p.at < ? LIMIT 10').bind(Date.now() - 864e5).all()).results;
  await Promise.all(rows.map(async ({ chat }) => {
    let d = {};
    try {
      const c = (await tg(env, 'getChat', { chat_id: chat }, token)).result;
      d = { id: String(c.id), username: c.username || '', name: [c.first_name, c.last_name].filter(Boolean).join(' ') };
      if (c.photo) {
        const f = (await tg(env, 'getFile', { file_id: c.photo.small_file_id }, token)).result;
        const r = await fetch('https://api.telegram.org/file/bot' + token + '/' + f.file_path);
        if (r.ok) d.photo = 'data:image/jpeg;base64,' + b64(await r.arrayBuffer());
      }
    } catch (_) { /* bot bloklangan bo‘lishi mumkin */ }
    await env.DB.prepare('INSERT OR REPLACE INTO profiles (chat, data, at) VALUES (?, ?, ?)').bind(chat, JSON.stringify(d), Date.now()).run();
  }));
}
export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (req.method === 'GET' && pathname === '/admin') return new Response(PANEL_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });
    if (req.method === 'POST' && pathname === '/admin/api') {
      let act = '';
      try { act = (await req.clone().json()).do; } catch (_) { /* OLD xatoni qaytaradi */ }
      const res = await OLD.fetch(req, act === 'msg' || act === 'all' ? { ...env, FROM_ADMIN: true } : env);
      if (!res.ok) return res;
      const j = await res.json();
      try {
        await panelTables(env);
        await panelProfiles(env);
        const extra = (await env.DB.prepare('SELECT d.dev, l.tg, p.data FROM devices d LEFT JOIN users u ON u.key = d.key LEFT JOIN logins l ON l.key = d.key LEFT JOIN profiles p ON p.chat = u.chat').all()).results;
        const by = new Map(extra.map(x => [x.dev, x]));
        j.users = j.users.map(u => ({ tickets: [], watches: [], ...u, tg: by.get(u.dev)?.tg || '', p: JSON.parse(by.get(u.dev)?.data || '{}') }));
      } catch (e) {
        j.note = 'Telegram ma’lumotlari olinmadi: ' + e.message;
        j.users = j.users.map(u => ({ tickets: [], watches: [], p: {}, tg: '', ...u }));
      }
      return json(j);
    }
    // Ilova Telegram ismini yuborsa, kirish usuli sifatida saqlanadi
    if (req.method === 'POST' && pathname !== '/telegram' && pathname !== '/userbot' && env.DB && +req.headers.get('content-length') <= MAX_BODY) {
      try {
        const m = await req.clone().json();
        if (typeof m.tg === 'string' && m.tg && isKey(m.key)) {
          await panelTables(env);
          await env.DB.prepare('INSERT OR REPLACE INTO logins (key, tg) VALUES (?, ?)').bind(m.key, clean(m.tg, 60)).run();
        }
      } catch (_) { /* asosiy so‘rov baribir bajariladi */ }
    }
    return OLD.fetch(req, env);
  }
};
