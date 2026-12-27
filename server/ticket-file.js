// Murojaatga biriktirilgan rasm/PDF admin botga yuboriladi. Kerak: Secret BOT_TOKEN, CHAT_ID.
// Ulash: export default withTicketFile(withFreeLimit(withApkBot(app)));
export const withTicketFile = app => ({
  ...app,
  async fetch(req, env, ctx) {
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/ticket') return app.fetch(req, env, ctx);
    const { file, ...body } = await req.json();
    const res = await app.fetch(new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(body) }), env, ctx);
    if (!file) return res;
    const out = await res.clone().json().catch(() => ({}));
    if (!out.ok) return res;
    try {
      if (file.data.length > 7e6 || !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) throw new Error('fayl');
      const bytes = Uint8Array.from(atob(file.data), c => c.charCodeAt(0));
      const form = new FormData();
      form.append('chat_id', env.CHAT_ID);
      form.append('caption', `Murojaat ilovasi · qurilma ${String(body.dev || '').slice(0, 20)}`);
      form.append('document', new Blob([bytes], { type: file.type }), String(file.name || 'fayl').slice(-60));
      const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: form });
      if (!r.ok) throw new Error('telegram');
      return res;
    } catch (e) {
      console.log('ticket-file', e);
      return Response.json({ ok: false, error: 'Matn yuborildi, lekin fayl yetib bormadi.' });
    }
  },
});
