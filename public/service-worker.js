// ─── BROS OF ST. HYACINTH — SERVICE WORKER ───────────────────────────────────
// Handles Web Push notifications. Lives at /service-worker.js (public folder).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = { title: "Bros of St. Hyacinth", body: "New activity in the chat." };
  try { data = event.data.json(); } catch {}

  // A call's time, in this phone's own time zone
  if (data.at && data.before) data.body = data.before + new Date(data.at).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title, {
        body:    data.body,
        icon:    "/logo192.png",
        badge:   "/logo192.png",
        tag:     data.tag || "bsh-notification",
        renotify: true,
        data:    { url: data.url || "/" },
      }),
      // Set the app icon badge to the unread count sent by the server.
      // Supported on iOS 16.4+ and Android Chrome for installed PWAs.
      typeof self.navigator !== "undefined" && self.navigator.setAppBadge
        ? self.navigator.setAppBadge(data.badge || 1)
        : Promise.resolve(),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // The place it is about, handed over in every way there is (see src/lib/go.js)
  const url = event.notification.data?.url || "/", at = Date.now();
  const place = new URL(url, self.location.origin).searchParams.get("go");
  const target = place ? `${url}&at=${at}` : url;
  const note = place && self.caches ? self.caches.open("bsh-go")
    .then((box) => box.put("/go", new Response(JSON.stringify({ place, at })))).catch(() => {}) : null;
  event.waitUntil(Promise.all([
    note,
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          if (place) client.postMessage({ go: place, at });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  ]));
});
