/* Zik Preps service worker: makes the app work with no data.
   After one visit with data, the app opens offline from the phone's storage.
   Updates: when index.html on the host changes, the new copy is saved in the
   background and the app shows "A new version is ready". You do not need to
   edit anything here when you update questions. Change CACHE only if you want
   to force every phone to clear its old saved copy. */
const CACHE = "zikpreps-v1";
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

// Fetch a fresh copy in the background and keep it. Tell the app if index.html changed.
function refresh(cache, request, key, isIndex) {
  return fetch(request, { cache: "no-cache" }).then(function (fresh) {
    if (!fresh || !fresh.ok || fresh.type === "opaque") return;
    if (!isIndex) return cache.put(key, fresh.clone());
    return cache.match(key).then(function (old) {
      if (!old) return cache.put(key, fresh.clone());
      return Promise.all([old.clone().text(), fresh.clone().text()]).then(function (t) {
        if (t[0] !== t[1]) {
          return Promise.all([cache.put(INDEX, fresh.clone()), cache.put(ROOT, fresh.clone())]).then(tellClients);
        }
      });
    });
  }).catch(function () { /* offline: keep the saved copy */ });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // leave WhatsApp and other sites alone

  var isNav = req.mode === "navigate";
  var key = isNav ? INDEX : req.url;
  var isIndex = isNav || url.href === INDEX || url.href === ROOT;

  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(key, { ignoreSearch: true }).then(function (hit) {
        var update = refresh(cache, isNav ? new Request(INDEX) : req, isIndex ? INDEX : key, isIndex);
        if (hit) {
          event.waitUntil(update);
          return hit;
        }
        // Not saved yet: go to the network and keep a copy.
        return fetch(req).then(function (res) {
          if (res && res.ok && res.type === "basic") cache.put(req.url, res.clone());
          return res;
        }).catch(function () {
          if (isNav) return cache.match(INDEX);
          return Response.error();
        });
      });
    })
  );
});
