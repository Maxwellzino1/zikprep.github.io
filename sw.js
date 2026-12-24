/* Zik Preps service worker. Online: students get the newest index.html.
   Offline: the saved copy opens. Change CACHE to clear old saved files. */
const CACHE = "zikpreps-v4";
const SCOPE = self.registration.scope;
const INDEX = new URL("index.html", SCOPE).href;
const ROOT = new URL("./", SCOPE).href;
const OPTIONAL = ["manifest.json", "icon-192.png", "icon-512.png"].map(function (f) {
  return new URL(f, SCOPE).href;
});

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // index.html is required. If it cannot be saved, the install fails and retries later.
      return cache
        .addAll([new Request(INDEX, { cache: "reload" }), new Request(ROOT, { cache: "reload" })])
        .then(function () {
          // Icons and manifest are saved too, but a missing one will not break offline mode.
          return Promise.all(
            OPTIONAL.map(function (u) {
              return cache.add(new Request(u, { cache: "reload" })).catch(function () {});
            })
          );
        });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      var old = keys.filter(function (k) { return k.indexOf("zikpreps-") === 0 && k !== CACHE; });
      return Promise.all(old.map(function (k) { return caches.delete(k); })).then(function () {
        return self.clients.claim().then(function () {
          if (old.length) return tellClients();
        });
      });
    })
  );
});

function tellClients() {
  return self.clients.matchAll({ type: "window" }).then(function (list) {
    list.forEach(function (c) { c.postMessage({ type: "update" }); });
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // leave WhatsApp and other sites alone

  var isNav = req.mode === "navigate";
  var clean = url.origin + url.pathname;
  var isIndex = clean === INDEX || clean === ROOT;

  // The app page: newest copy first. The saved copy is used when offline or very slow.
  if (isNav || isIndex) {
    event.respondWith(caches.open(CACHE).then(function (cache) {
      var network = fetch(INDEX, { cache: "no-cache" }).then(function (res) {
        if (!res.ok) throw new Error("bad response");
        return cache.put(INDEX, res.clone()).then(function () { return res; });
      });
      event.waitUntil(network.catch(function () {}));
      var saved = function () { return cache.match(INDEX); };
      var slow = new Promise(function (resolve) { setTimeout(resolve, 5000); }).then(saved);
      return Promise.race([network, slow.then(function (hit) { return hit || network; })]).catch(saved);
    }));
    return;
  }

  // Icons and other files: saved copy first, refreshed in the background.
  event.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      var network = fetch(req, { cache: "no-cache" }).then(function (res) {
        if (res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      });
      if (!hit) return network;
      event.waitUntil(network.catch(function () {}));
      return hit;
    });
  }));
});

// Notifications sent from Firebase Messaging
self.addEventListener("push", function (event) {
  var d = {};
  try { d = event.data.json(); } catch (e) {}
  var n = d.notification || d.data || {};
  event.waitUntil(self.registration.showNotification(n.title || "Zik Preps", { body: n.body || "You have a new update." }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    var open = list.filter(function (c) { return c.url.indexOf(self.registration.scope) === 0; })[0];
    return open ? open.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
