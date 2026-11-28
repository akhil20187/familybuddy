// Buddy's service worker. It caches nothing on purpose: every request goes to the network as
// usual. Having one (with a fetch handler) is what lets browsers offer "Install app", so Buddy
// opens in its own window / from the home screen like a real app instead of a browser tab.
//
// It also shows notifications the family server sends (see server/src/push.ts), and opens the
// right screen when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch (e) {
    note = { body: event.data ? event.data.text() : "" };
  }
  const url = note.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Buddy's reply in the very chat someone is looking at: they can see it, no need to buzz.
      // Anything else (a reminder, a birthday) always shows, even if it lands in the open chat.
      const isReply = typeof note.tag === "string" && note.tag.indexOf("chat-") === 0;
      const watching = windows.some((w) => w.visibilityState === "visible" && new URL(w.url).pathname === url);
      if (isReply && watching) return;
      return self.registration.showNotification(note.title || "Buddy", {
        body: note.body || "",
        tag: note.tag,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => "focus" in w);
      if (open) {
        return open.focus().then((w) => (w && "navigate" in w ? w.navigate(url) : null)).catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    }),
  );
});
