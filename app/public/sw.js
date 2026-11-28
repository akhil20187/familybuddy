// Buddy's service worker. It caches nothing on purpose: every request goes to the network as
// usual. Having one (with a fetch handler) is what lets browsers offer "Install app", so Buddy
// opens in its own window / from the home screen like a real app instead of a browser tab.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
