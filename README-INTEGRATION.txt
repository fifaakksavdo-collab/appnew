CHIPTA ILOVASI — CLOUDFLARE WORKER INTEGRATSIYASI

O‘zgartirishlar:
- App.js: SERVER manzili Worker URL ga almashtirildi; report xabarlari Worker'ga uzatiladi.
- ui.html: Setup sahifasida ko‘rsatilgan ochiq kalit PUB sifatida joylashtirildi.
- Admin panel: ilova /sync orqali holatini yuboradi va admin bergan obunani oladi.
- server/server.js: eski Node server faol ishlatilmaydi.

Cloudflare sozlamalari:
1. Server kodi (admin panel bilan) Cloudflare’da turibdi: uni o‘zgartirish shart emas. Bu arxivda worker.js yo‘q.
2. Settings > Variables and Secrets: Secret BOT_TOKEN (Telegram bot tokeni), Secret CHAT_ID (admin chat ID), Secret USER_BOT_TOKEN (foydalanuvchi boti tokeni). Saqlagach Deploy qiling va admin botda ham, foydalanuvchi botida ham Start bosing.
3. D1 binding: Variable name DB, o‘zingiz yaratgan D1 bazasini tanlang.
4. https://chiptabron.fifaakksavdo.workers.dev/setup ni oching. D1 da oldingi kalit bo‘lsa shu kalit saqlanadi.

APK:
GitHub Actions workflow (apk.yml) saqlangan. Yangilangan fayllarni repository ga joylab, Actions orqali APK build qiling.

Eslatma:
- To‘lov avtomatik tekshirilmaydi: admin to‘lovni taps kabinetida tekshiradi va Telegram tugmasi orqali qo‘lda tasdiqlaydi.
- Worker oddiy IP rate-limit ishlatadi; ishlab chiqarishdan oldin Cloudflare WAF/rate-limit qoidasini ham yoqing.
- BOT_TOKEN va CHAT_ID ni ZIP, APK yoki ochiq kodga kiritmang.
- PDF fayl 7 MB dan kichik bo‘lishi kerak.
