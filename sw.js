/* لسان — service worker بسيط: بيحفظ هيكل التطبيق عشان يفتح من غير نت،
   وبيعدّي أي طلب برّه الموقع (Supabase وGroq والخطوط) زي ما هو.
   الصفحة بتتجاب من الشبكة دايمًا (revalidate) عشان التطبيق المتسطّب
   ياخد أي تحديث من أول فتحة، من غير ما حد يحتاج يفتح رابط بكاش بست. */
const CACHE = 'lisan-v9';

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

/* ===== الإشعارات =====
   من غير الهاندلرز دول، أي push بيوصل للـservice worker ومش بيتعرض لل مستخدم
   خالص: مفيش نوتیفيكيشن بيظهر ومفيش صوت. الهاندلر بيعرض اللي جاي من
   الدالة (title/body/url) ولو جاي نص عادي بيعرضه زي ما هو. */
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (err) {
    try { d = { body: (e.data && e.data.text && e.data.text()) || '' }; } catch (e2) { d = {}; }
  }
  if (!d || typeof d !== 'object') d = {};
  const title = d.title || 'لسان';
  const opts = {
    body: d.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    lang: 'ar',
    dir: 'rtl',
    tag: d.tag || 'lisan-daily',
    data: { url: d.url || './#/app' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './#/app';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c && 'focus' in c) {
          return c.focus().then(() => {
            try { c.postMessage({ lisan: 'open', url: target }); } catch (err) {}
          });
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
