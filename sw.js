/* لسان — service worker بسيط: بيحفظ هيكل التطبيق عشان يفتح من غير نت،
   وبيعدّي أي طلب برّه الموقع (Supabase وGroq والخطوط) زي ما هو.
   الصفحة بتتجاب من الشبكة دايمًا (revalidate) عشان التطبيق المتسطّب
   ياخد أي تحديث من أول فتحة، من غير ما حد يحتاج يفتح رابط بكاش بست. */
const CACHE = 'lisan-v12';

/* مش بنحفظ الصفحة وقت التركيب: لو التركيب حصل والسيرفر لسه بيقدّم نسخة قديمة،
   كانت الصفحة القديمة بتتحفظ وتفضل هي اللي بتتقدّم. الصفحة بتتحفظ وقت الاستخدام بس. */
const SHELL = ['./manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* الميديا مالهاش دعوة بالكاش خالص: الفيديو بيتبعت بطلب Range،
     ولو الـSW رد عليه بملف كامل التشغيل بيقف في النص. بنسيبها للشبكة. */
  const isMedia = /\.(mp4|webm|m4v|mov|mp3|ogg|wav|m4a)$/i.test(url.pathname);
  if (isMedia || req.headers.get('range')) return;

  /* ملف الـseed اسمه فيه هاش المحتوى: cache-first، أول مرة بينزل وبعدها من الكاش
     فورًا، ولما المحتوى يتغير الاسم بيتغير فمفيش نسخة قديمة عالقة. */
  const isSeed = /course-seed\.[a-f0-9]{6,}\.js$/i.test(url.pathname);
  if (isSeed) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((r) => {
        if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return r;
      }))
    );
    return;
  }

  /* صور كلمات الأطفال: cache-first — أول ما تتنزّل تفضل موجودة أوفلاين،
     وفي نفس الوقت بنحدّثها في الخلفية لو النت شغال. */
  const isKidImg = /\/assets\/img\//.test(url.pathname);
  if (isKidImg) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req).then((r) => {
          if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return r;
        }).catch(() => hit || Response.error());
        return hit || net;
      })
    );
    return;
  }

  const isAsset = /\.(png|svg|webmanifest|js)$/i.test(url.pathname);

  if (req.mode === 'navigate' || isAsset) {
    /* بنبني طلب جديد بدل ما نبعت طلب التنقّل زي ما هو: طلب التنقّل mode=navigate
       ومش مضمون يتقبل في fetch()، ولو اتقبل ممكن ياخد من كاش المتصفح.
       الطلب الجديد cache:'reload' بيجبر السيرفر (وGitHub Pages) يرجّع آخر نسخة. */
    const fresh = new Request(url.href, { cache: 'reload', credentials: 'include', redirect: 'follow' });
    e.respondWith(
      fetch(fresh)
        .then((r) => {
          if (r && r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return r;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit ||
            (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))
        )
    );
    return;
  }

  e.respondWith(fetch(req).then((r) => {
    if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req).then((hit) => hit || Response.error())));
});
