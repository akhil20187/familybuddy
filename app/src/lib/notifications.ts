// Notifications on this device (web only). The browser asks the person once; after that it hands
// us an address the family server can send notes to, which we pass on (see server/src/push.ts).
// The notes themselves are shown by the background helper, public/sw.js.
import { Platform } from "react-native";
import { api } from "./api";

export type Support = "yes" | "install-first" | "no";

/** Can this device get notifications? iPhones and iPads only once Buddy is on the home screen. */
export function support(): Support {
  if (Platform.OS !== "web" || typeof window === "undefined") return "no";
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (apple && !installed) return "install-first";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "no";
  return "yes";
}

/** Has the person said no in the browser? Then only the browser's own settings can undo it. */
export const blocked = () => support() === "yes" && Notification.permission === "denied";

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
}

/** This device's current address, if notifications are on here. */
export async function current(): Promise<PushSubscription | null> {
  if (support() !== "yes") return null;
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

function keyBytes(base64url: string) {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}

/** Ask the browser, then tell the server where to send. Returns false if the person said no. */
export async function turnOn(serverKey: string): Promise<boolean> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return false;
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(serverKey) }));
  await api.addNotifyDevice(sub.toJSON());
  return true;
}

/** Stop notifications on this device: here and on the server. */
export async function turnOff() {
  const sub = await current().catch(() => null);
  if (!sub) return;
  await api.removeNotifyDevice(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/**
 * Each time the app opens for a grown-up: tell the server this device's time zone (quiet hours
 * follow it), and, if notifications are on here, that they are now for this person. A browser
 * someone else used before (their sign-in ran out) then stops getting their notifications.
 */
export async function checkThisDevice() {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz) await api.saveTimeZone(tz).catch(() => {});
  const sub = await current().catch(() => null);
  if (sub) await api.addNotifyDevice(sub.toJSON()).catch(() => {});
}

/** Signing out, or handing the device to the kids: its notifications must stop too. */
export const forgetThisDevice = () => turnOff().catch(() => {});
