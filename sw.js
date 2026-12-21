/* لسان — service worker بسيط: بيحفظ هيكل التطبيق عشان يفتح من غير نت،
   وبيعدّي أي طلب برّه الموقع (Supabase وGroq والخطوط) زي ما هو.
   الصفحة والأيقونات والمانيفست بيتجابوا من الشبكة الأول،
   عشان أي تحديث في التطبيق أو الأيقونة يوصل من غير ما الكاش يعلّق عليه. */
const CACHE = 'lisan-v7';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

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
    /* cache:'reload' مهم: من غيره fetch بياخد الصفحة من كاش المتصفح (GitHub Pages
       بيحط max-age=600) فالتطبيق المتسطّب بيفضل يفتح على نسخة قديمة عشر دقايق. */
    e.respondWith(
      fetch(req, { cache: 'reload' })
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return r;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        )
    );
    return;
  }

  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
