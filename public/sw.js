const CACHE_NAME = "parth-seva-portal-v32";
const PRECACHE_SHELL = ["/", "/portal_motion.css", "/portal_motion.js", "/manifest.json", "/icon.svg"];
const NEVER_CACHE_RE = /^\/(?:api\/|admin|agent|display|card)/i;
const STATIC_SWR_RE = /\.(?:js|css|svg|png|webp|jpg|json)(?:\?|$)/i;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(PRECACHE_SHELL).catch(() => {})));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || NEVER_CACHE_RE.test(url.pathname)) {
    return;
  }
  // Never store authenticated or query-heavy sensitive requests in shared SW cache
  if (url.search && /pin=|token=|mobile=|aadhaar=/i.test(url.search)) return;
  // Serve static bundles/images/villages JSON from cache first to minimize host egress
  if (STATIC_SWR_RE.test(url.pathname) && url.pathname !== "/sw.js") {
    e.respondWith(
      caches.open(CACHE_NAME).then((cache) => cache.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request).then((res) => {
          if (res && res.status === 200 && res.type === "basic" && !/no-store/i.test(String(res.headers.get("Cache-Control") || ""))) {
            cache.put(e.request, res.clone()).catch(() => {});
          }
          return res;
        });
      }))
    );
    return;
  }
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res && res.status === 200 && res.type === "basic") {
        const cc = String(res.headers.get("Cache-Control") || "");
        if (!/no-store/i.test(cc)) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, clone)).catch(() => {});
        }
      }
      return res;
    }).catch(() => caches.match(e.request))
  );
});

const SW_ALLOWED_PATHS = new Set(["/", "/track", "/admin", "/agent"]);
const SW_RECENT_NOTIFS = new Map();
self.addEventListener("notificationclick", (e) => {
  e.notification?.close?.();
  const data = (e.notification && e.notification.data && typeof e.notification.data === "object") ? e.notification.data : {};
  const tag = String(e.notification?.tag || data.nid || data.url || "");
  const now = Date.now();
  if (tag && SW_RECENT_NOTIFS.has(tag) && (now - SW_RECENT_NOTIFS.get(tag)) < 2500) return;
  if (tag) SW_RECENT_NOTIFS.set(tag, now);

  // Treat payload as untrusted: allowlist only same-origin paths + safe alphanumeric params
  let targetUrl = "/";
  try {
    const raw = String(data.url || data.path || "/").trim();
    if (!/^(?:javascript|data|vbscript|file|intent):/i.test(raw)) {
      const u = new URL(raw, self.location.origin);
      if (u.origin === self.location.origin) {
        const cleanPath = u.pathname.replace(/\/+$/, "") || "/";
        if (SW_ALLOWED_PATHS.has(cleanPath)) {
          const outParams = new URLSearchParams();
          const ord = (u.searchParams.get("order") || u.searchParams.get("q") || "").trim().replace(/^#/, "");
          const tab = (u.searchParams.get("tab") || "").trim().toLowerCase();
          if (ord && /^[A-Za-z0-9_-]{2,36}$/.test(ord)) outParams.set(cleanPath === "/track" ? "q" : "order", ord);
          if (tab && /^(?:orders|rep|cfg)$/.test(tab)) outParams.set("tab", tab);
          const qs = outParams.toString();
          targetUrl = cleanPath + (qs ? `?${qs}` : "");
        }
      }
    }
  } catch { targetUrl = "/"; }

  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const cl of list) {
        try {
          const cu = new URL(cl.url);
          if (cu.origin === self.location.origin && "focus" in cl) {
            cl.postMessage({ type: "PARTH_NOTIF_OPEN", targetUrl, nid: tag });
            return cl.focus();
          }
        } catch {}
      }
      return self.clients.openWindow(targetUrl);
    }).catch(() => {})
  );
});
