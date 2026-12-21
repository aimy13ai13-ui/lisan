/* لسان — service worker بسيط: بيحفظ هيكل التطبيق عشان يفتح من غير نت،
   وبيعدّي أي طلب برّه الموقع (Supabase وGroq والخطوط) زي ما هو.
   الصفحة والأيقونات والمانيفست بيتجابوا من الشبكة الأول،
   عشان أي تحديث في التطبيق أو الأيقونة يوصل من غير ما الكاش يعلّق عليه. */
const CACHE = 'lisan-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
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

  const isAsset = /\.(png|svg|webmanifest)$/i.test(url.pathname);

  if (req.mode === 'navigate' || isAsset) {
    e.respondWith(
      fetch(req)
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

/* ============================================================
   تنبيهات الويب: بنستقبل الرسالة من السيرفر ونعرضها،
   والضغط عليها بيفتح التطبيق.
   ============================================================ */
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_e) { data = { title: 'لسان', body: e.data ? e.data.text() : '' }; }
  const title = data.title || 'لسان';
  const body = data.body || '';
  e.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      tag: data.kind || 'lisan',
      data: { url: data.url || './#/app' },
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './#/app';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) { c.navigate(target); return c.focus(); } }
      return self.clients.openWindow(target);
    })
  );
});
