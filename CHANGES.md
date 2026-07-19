# O'zgarishlar hisoboti — 2026 yangilanish

Bu fayl ikkita so'rov (Bot API 2026 yangilanishlari + Mini App premium
redizayn) asosida qo'shilgan barcha o'zgarishlarning to'liq ro'yxati.

**Asosiy qoida butun loyiha davomida saqlandi: mavjud kod, dizayn,
matnlar, tugmalar, callback'lar va menyular o'zgartirilmadi yoki olib
tashlanmadi — faqat yangi, alohida modullar qo'shildi.**

---

## 1-QISM — Bot API (backend)

| Yangi fayl / o'zgargan joy | Nima uchun | Manba (Bot API) | Zarar? |
|---|---|---|---|
| `src/services/deepLinkService.js` (yangi) | `/start movie_KOD` orqali to'g'ridan-to'g'ri kino ochish | Deep Linking (asosdan) | Yo'q |
| `src/handlers/user/start.js` (+6 qator) | Yuqoridagi servisdan foydalanish; bare `/start` o'zgarmagan | — | Yo'q |
| `src/handlers/user/miniAppBridge.js` (yangi) | Mini App'ning "Tomosha qilish"/"Yuklab olish" tugmalarini ishga tushirish | `web_app_data` (Bot API 6.0) | Yo'q |
| `src/bot.js` (+4 qator) | Yuqoridagi handler'ni ro'yxatdan o'tkazish | — | Yo'q |
| `src/services/posterProxyService.js` (yangi) | `file_id`ni brauzer posterga aylantirish | `getFile` | Yo'q |
| `src/services/webAppAuthService.js` (yangi) | Mini App foydalanuvchisini xavfsiz tekshirish | initData HMAC (rasmiy) | Yo'q |
| `src/api/server.js` (+~90 qator) | `/api/poster/:code`, `/api/favorites` (GET/POST/DELETE) — barchasi yangi endpoint | — | Yo'q, eski endpointlar o'zgarmagan |
| `src/services/starsService.js` (yangi, faol emas) | Kelajakda Stars asosidagi ixtiyoriy funksiya uchun tayyor infratuzilma | Stars (XTR), Bot API 7.4/9.1 | Yo'q — hech qayerga ulanmagan |
| `src/services/botIdentity.js` (yangi) | Bot username'ni Mini App uchun saqlash (share funksiyasi uchun) | `getMe` | Yo'q |
| `index.js` (+6 qator) | Startup vaqtida bot username olish | — | Yo'q |

**Qo'shilmagan:** Rich Messages (Telegraf hali qo'llamaydi), Telegram
Gifts (mos emas), Business API (mos emas), Guest Bots (BotFather
sozlamasi — kod talab qilmaydi).

---

## 2-QISM — Mini App (frontend)

Uch fayl ham premium darajaga ko'tarildi, lekin **API endpoint
manzillari, ma'lumot maydonlari (`movie.code`, `movie.name` va h.k.),
va `sendData` orqali yuboriladigan `open_movie` action formati bir xil
qoldi** — shuning uchun backend hech qanday buzilishsiz ishlaydi.

### Yangi qo'shilgan sahifalar/bo'limlar
- **Hero Banner** — endi haqiqiy kino backdropi, "Tomosha qilish" va
  "Sevimlilar" tugmalari bilan (ishlaydi)
- **Profil** — Telegram avatari/ismi, statistikalar, tarix
- **Janrlar** — alohida to'liq ekran, premium gradient kartalar
- **Sevimlilar** — endi serverga sinxronlanadi (`initData` orqali),
  Grid/List ko'rinishi, saralash
- **Aqlli qidiruv** — jonli takliflar, trend va oxirgi qidiruvlar
- **Davom ettirish** va **Siz uchun tavsiya** — client-side hisoblanadi

### Dizayn
- Glassmorphism (blur + shaffof qatlamlar), yumshoq soyalar,
  mikroanimatsiyalar (fade/scale/slide/ripple/shimmer/pull-to-refresh)
- Mavjud "terminal/neon" rang palitrasi, fontlar va CSS token nomlari
  **butunlay saqlanib qoldi** — faqat sifat oshirildi

### Telegram native integratsiyasi (yangi)
- `requestFullscreen`, `BackButton`, `HapticFeedback` (kengaytirilgan),
  `safeAreaInset` sinxronizatsiyasi, `shareMessage`/`switchInlineQuery`

### Muhim texnik tuzatish
`movie.poster_id` — Telegram `file_id`, brauzerda ishlamaydi edi.
Yangi `/api/poster/:code` proksi orqali endi posterlar chinakam
ko'rinadi (avval bu funksiya umuman ishlamas edi).

---

## Ishga tushirish uchun eslatma

Yangi Favorites API ishlashi uchun hech qanday qo'shimcha sozlash
kerak emas — mavjud `.env` va `usersRepo` bilan ishlaydi. Agar
`API_ENABLED=true` bo'lmasa, Mini App umuman ishga tushmaydi (bu —
loyihaning oldindan mavjud xatti-harakati, o'zgartirilmadi).
