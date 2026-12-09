// Service worker: يشغّل الموقع بدون نت (الواجهة + المكتبات + الصور المتشافة) والرسايل بتتخزّن وتتبعت لما النت يرجع.
const V = "v4", CACHE = "venom-" + V, CDN = "venom-cdn-" + V, MEDIA = "venom-media-" + V;
const CDN_HOSTS = ["www.gstatic.com", "cdn.tailwindcss.com"];
const MEDIA_HOSTS = ["res.cloudinary.com"];
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const LIBS = ['https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js', 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js', 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js'].concat(["https://cdn.tailwindcss.com"]);
const MEDIA_MAX = 150;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(Promise.all([
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}),
    caches.open(CDN).then((c) => Promise.all(LIBS.map((u) => fetch(u).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => {})))),
  ]));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => ![CACHE, CDN, MEDIA].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));
async function trim(name, max) {
  const c = await caches.open(name), keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);

  // مكتبات Firebase وTailwind: النسخة المحفوظة فورًا وتتحدّث في الخلفية
  if (CDN_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(CDN).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }

  // صور/ملفات Cloudinary اللي اتشافت قبل كده تفتح بدون نت
  if (MEDIA_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(MEDIA).then(async (c) => {
      const hit = await c.match(req.url);
      if (hit) return hit;
      try {
        const res = await fetch(new Request(req.url, { mode: "cors" }));
        if (res.ok) { c.put(req.url, res.clone()).then(() => trim(MEDIA, MEDIA_MAX)).catch(() => {}); return res; }
      } catch (_) {}
      return fetch(req);
    }));
    return;
  }

  if (url.origin !== self.location.origin) return; // باقي الطلبات الخارجية (Firestore وغيره) للشبكة مباشرة

  // فتح الموقع: الشبكة لو سريعة (3.5 ثانية) وإلا النسخة المحفوظة
  if (req.mode === "navigate") {
    e.respondWith(
      Promise.race([fetch(req), timeout(3500)])
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("index.html", copy)).catch(() => {}); return res; })
        .catch(() => caches.match("index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // باقي ملفات الموقع: المحفوظ فورًا وتتحدّث في الخلفية
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => hit);
      return hit || net;
    })
  );
});

// ===== إشعارات فورية (FCM عبر Web Push) =====
self.addEventListener("push", (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) {}
  const d = p.data || p.notification || p;
  const title = d.title || "VENOM";
  e.waitUntil(self.registration.showNotification(title, { body: d.body || "", icon: "icon-192.png", badge: "icon-192.png", tag: d.room || "venom", data: { room: d.room || "" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) return c.focus(); }
    return clients.openWindow("./");
  }));
});
