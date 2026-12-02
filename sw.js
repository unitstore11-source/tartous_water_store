var CACHE_NAME = "tartous-wms-v2";
var ASSETS_TO_CACHE = ["./", "./index.html", "./app.js", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(function (c) { return c.addAll(ASSETS_TO_CACHE); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// الشبكة أولاً (لتصل التحديثات فوراً) ثم الكاش عند انقطاع الاتصال. لا يُخزَّن أي طلب للخادم (API).
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then(function (resp) {
      var copy = resp.clone();
      caches.open(CACHE_NAME).then(function (c) { c.put(event.request, copy); });
      return resp;
    }).catch(function () { return caches.match(event.request); })
  );
});
