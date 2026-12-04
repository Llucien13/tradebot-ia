import { cloudPushCommand, readCloudPushKey, type CloudPaperSession } from "@/lib/cloud-paper-api";

// Notifications Web Push. Sur iPhone : uniquement depuis l'application ajoutée à l'écran d'accueil (iOS 16.4+).
export type PushSupport = "ok" | "ios-install" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (ios && !standalone) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return "ok";
}

export async function registerServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

function keyBytes(base64url: string) {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - base64url.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

export async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function enablePush(session: CloudPaperSession) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications refusées. Autorisez-les dans Réglages → Notifications → TradeBot IA.");
  const reg = (await registerServiceWorker()) ?? await navigator.serviceWorker.ready;
  const publicKey = await readCloudPushKey();
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const existing = sub.options.applicationServerKey;
    const same = existing && btoa(String.fromCharCode(...new Uint8Array(existing))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
    if (!same) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  return cloudPushCommand(session, { action: "subscribe", subscription: sub.toJSON() });
}

export async function disablePush(session: CloudPaperSession) {
  const sub = await currentSubscription();
  if (!sub) return;
  await cloudPushCommand(session, { action: "unsubscribe", endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}
