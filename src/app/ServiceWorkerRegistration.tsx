"use client";

import { useEffect, useState } from "react";
import styles from "./ServiceWorkerRegistration.module.css";

const UPDATE_INTERVAL_MS = 30 * 60 * 1000;

export const APP_UPDATING_EVENT = "shabat:app-updating";
export const UPDATE_CITIES_KEY = "shabatCitiesBeforeUpdate";

export default function ServiceWorkerRegistration() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !window.isSecureContext ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    let disposed = false;
    let registration: ServiceWorkerRegistration | undefined;
    let controller = navigator.serviceWorker.controller;
    let lastCheck = 0;

    function onControllerChange() {
      const nextController = navigator.serviceWorker.controller;
      if (controller && nextController && controller !== nextController) {
        setUpdateReady(true);
      }
      controller = nextController;
    }

    function checkForUpdate() {
      if (
        !registration ||
        !navigator.onLine ||
        document.visibilityState !== "visible" ||
        Date.now() - lastCheck < 30_000
      ) {
        return;
      }
      lastCheck = Date.now();
      registration.update().catch((error: unknown) => {
        console.error("Failed to check for application updates", error);
      });
    }

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", checkForUpdate);
    window.addEventListener("focus", checkForUpdate);
    window.addEventListener("online", checkForUpdate);

    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then((result) => {
        if (disposed) return;
        registration = result;
        checkForUpdate();
      })
      .catch((error: unknown) => {
        console.error("Failed to register application service worker", error);
      });

    const interval = window.setInterval(checkForUpdate, UPDATE_INTERVAL_MS);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", checkForUpdate);
      window.removeEventListener("focus", checkForUpdate);
      window.removeEventListener("online", checkForUpdate);
    };
  }, []);

  if (!updateReady) return null;

  function applyUpdate() {
    window.dispatchEvent(new Event(APP_UPDATING_EVENT));
    window.location.reload();
  }

  return (
    <div className={styles.banner} role="status" aria-live="polite">
      <p className={styles.message}>גרסה חדשה של האפליקציה זמינה.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.reloadButton} onClick={applyUpdate}>
          רענן עכשיו
        </button>
        <button
          type="button"
          className={styles.dismissButton}
          onClick={() => setUpdateReady(false)}
        >
          מאוחר יותר
        </button>
      </div>
    </div>
  );
}
