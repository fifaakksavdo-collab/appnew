// User bot: "Ilovani yuklab olish" menyusi kanaldagi APK ni yuboradi.
// Kerak: Secret USER_BOT_TOKEN, Variable APK_CHANNEL (@kanal_nomi), D1 binding DB,
// ixtiyoriy APK_MSG_ID (APK turgan post raqami). User bot kanalda admin bo‘lsin.

const tg = (env, method, body) => fetch(`https://api.telegram.org/bot${env.USER_BOT_TOKEN}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
}).then(r => r.json());

const table = env => env.DB.prepare('CREATE TABLE IF NOT EXISTS apk_file (id INTEGER PRIMARY KEY, msg INTEGER)').run();
const sameChannel = (chat, env) => {
  const want = String(env.APK_CHANNEL || '').toLowerCase();
  return !!want && (want === String(chat.id) || want === '@' + String(chat.username || '').toLowerCase());
};

async function handle(u, env) {
  // Kanalga yangi APK joylansa, post raqami eslab qolinadi
  const post = u.channel_post;
  if (post?.document?.file_name?.toLowerCase().endsWith('.apk') && sameChannel(post.chat, env)) {
    await table(env);
    await env.DB.prepare('INSERT OR REPLACE INTO apk_file (id, msg) VALUES (1, ?)').bind(post.message_id).run();
    return true;
  }
  const m = u.message;
  if (!m || m.chat.type !== 'private' || !/^\/apk\b|ilovani yuklab olish/i.test(m.text || '')) return false;
  await table(env);
  const row = await env.DB.prepare('SELECT msg FROM apk_file WHERE id = 1').first();
  const id = row?.msg || Number(env.APK_MSG_ID);
  const res = id && await tg(env, 'copyMessage', {
    chat_id: m.chat.id, from_chat_id: env.APK_CHANNEL, message_id: id, reply_markup: { remove_keyboard: true },
  });
  if (!res || !res.ok) await tg(env, 'sendMessage', { chat_id: m.chat.id, text: 'Ilova fayli hozircha topilmadi. Birozdan keyin qayta urinib ko‘ring.' });
  return true;
}

// Menyuda faqat bitta tugma qoldiriladi
async function setup(env) {
  const commands = [{ command: 'apk', description: 'Ilovani yuklab olish' }];
  for (const scope of [{ type: 'all_private_chats' }, { type: 'all_group_chats' }, { type: 'all_chat_administrators' }]) await tg(env, 'deleteMyCommands', { scope });
  const a = await tg(env, 'setMyCommands', { commands });
  const b = await tg(env, 'setChatMenuButton', { menu_button: { type: 'commands' } });
  const hook = (await tg(env, 'getWebhookInfo')).result || {};
  const allowed = hook.allowed_updates;
  return Response.json({
    menyu: a.ok && b.ok, webhook: !!hook.url,
    kanal_postlari: !allowed?.length || allowed.includes('channel_post') ? 'keladi' : 'kelmaydi: APK_MSG_ID ni kiriting',
  });
}

export const withApkBot = app => ({
  ...app,
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname === '/apk-setup') return setup(env);
    if (req.method === 'POST') {
      try { if (await handle(await req.clone().json(), env)) return new Response('ok'); } catch (e) { console.log('apk-bot', e); }
    }
    return app.fetch(req, env, ctx);
  },
});
