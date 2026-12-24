import { useEffect } from "react";
import { API_BASE } from "./api";

// ─── PUSH NOTIFICATIONS ───────────────────────────────────────────────────────
// Registers the service worker, fetches the VAPID key, subscribes the device,
// and posts the subscription to the server. Call once on mobile when logged in.
export function usePushNotifications(token) {
  useEffect(() => {
    if (!token) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    let swReg = null;

    const setup = async () => {
      try {
        // Register (or reuse) our service worker
        swReg = await navigator.serviceWorker.register("/service-worker.js");

        // Fetch VAPID public key from server
        const keyRes = await fetch(`${API_BASE}/api/push/vapid-public-key`);
        if (!keyRes.ok) return; // push not configured on server yet
        const { key } = await keyRes.json();

        // Check existing subscription
        let sub = await swReg.pushManager.getSubscription();
        if (!sub) {
          // Request permission then subscribe
          const permission = await Notification.requestPermission();
          if (permission !== "granted") return;
          sub = await swReg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(key),
          });
        }

        // Send subscription to server
        await fetch(`${API_BASE}/api/push/subscribe`, {
          method:  "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body:    JSON.stringify(sub.toJSON()),
        });
      } catch (err) {
        console.warn("Push setup failed:", err.message);
      }
    };

    setup();
  }, [token]);
}

// Converts a base64 VAPID key string to a Uint8Array (required by subscribe())
export function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64  = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw     = atob(base64);
  const output  = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}
