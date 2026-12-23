// Service worker: lets the web app be installed, and shows alerts on the phone
// while the app is closed. Requests go straight to the network, with one
// exception: the kitchen/bar order tablet (/kitchen) opens from the copy it
// kept (web/lib/screens.ts keepForOffline) when there is no internet.
// Chrome/Android need a fetch handler before they offer "Install app".

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const KITCHEN_CACHE = "kitchen-page";
const isKitchen = (url) => {
  try {
    return new URL(url).pathname === "/kitchen";
  } catch {
    return false;
  }
};

/** The network first; the kept copy when it fails or takes too long. */
async function networkOrKept(request, key) {
  const net = fetch(request);
  net.catch(() => undefined);
  const kept = await caches.open(KITCHEN_CACHE).then((c) => c.match(key, { ignoreVary: true })).catch(() => undefined);
  if (!kept) return net;
  const slow = new Promise((resolve) => setTimeout(() => resolve(kept), 5000));
  return Promise.race([net.catch(() => kept), slow]);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && isKitchen(request.url)) {
    event.respondWith(networkOrKept(request, "/kitchen"));
  } else if (url.pathname.startsWith("/_next/static/") && (isKitchen(request.referrer) || request.referrer.includes("/_next/static/"))) {
    event.respondWith(networkOrKept(request, url.pathname + url.search));
  }
  // Everything else: the browser handles it normally.
});

// ── Alerts (sent by backend/src/modules/web-push) ─────────────────────────

// Safari stops sending to an app that gets an alert without showing it, so
// there the phone always shows it, even with the app open.
const MUST_SHOW = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrom/.test(self.navigator.userAgent);

const openPages = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

/** Ask a page the person is looking at if it rings for this alert itself. */
function pageRings(page, kind) {
  return new Promise((resolve) => {
    const line = new MessageChannel();
    line.port1.onmessage = (e) => resolve(e.data === true);
    setTimeout(() => resolve(false), 500);
    page.postMessage({ type: "alert-shown-here?", kind }, [line.port2]);
  });
}

async function showAlert(alert) {
  if (!MUST_SHOW && alert.kind !== "test") {
    const looking = (await openPages()).filter((p) => p.visibilityState === "visible");
    if ((await Promise.all(looking.map((p) => pageRings(p, alert.kind)))).includes(true)) return;
  }
  await self.registration.showNotification(alert.title || "QR Café", {
    body: alert.body || "",
    tag: alert.tag || undefined,
    renotify: !!alert.tag,
    icon: "/icons/icon-192.png",
    vibrate: [900, 200, 900, 200, 900],
    data: { url: alert.url || "/" },
  });
}

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data?.json() ?? {};
  } catch {
    // not ours: still show something, the browser expects it
  }
  event.waitUntil(showAlert(alert));
});

async function openAlert(path) {
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin) return;
  const area = "/" + url.pathname.split("/")[1];
  const page = (await openPages()).find((p) => {
    const at = new URL(p.url).pathname;
    return at === area || at.startsWith(area + "/");
  });
  if (!page) return void (await self.clients.openWindow(url.href));
  await page.focus().catch(() => undefined);
  // A cashier or waiter in the middle of an order stays where they are.
  if (area === "/dashboard" && page.url !== url.href) await page.navigate(url.href).catch(() => self.clients.openWindow(url.href));
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openAlert(event.notification.data?.url || "/"));
});
