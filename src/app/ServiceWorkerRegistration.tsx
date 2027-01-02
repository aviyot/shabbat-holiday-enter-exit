"use client";

import { useEffect } from "react";

const UPDATE_INTERVAL_MS = 30 * 60 * 1000;

export const APP_UPDATING_EVENT = "shabat:app-updating";
export const UPDATE_CITIES_KEY = "shabatCitiesBeforeUpdate";

export default function ServiceWorkerRegistration() {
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
    let updatePending = false;
    let reloading = false;

    function applyPendingUpdate() {
      if (!updatePending || reloading || !navigator.onLine) {
        return false;
      }
      updatePending = false;
      reloading = true;
      window.dispatchEvent(new Event(APP_UPDATING_EVENT));
      window.location.reload();
      return true;
    }

    function onControllerChange() {
      const nextController = navigator.serviceWorker.controller;
      if (controller && nextController && controller !== nextController) {
        updatePending = true;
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

    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (applyPendingUpdate()) return;
      checkForUpdate();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      if (applyPendingUpdate()) return;
      checkForUpdate();
    }

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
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
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", checkForUpdate);
      window.removeEventListener("online", checkForUpdate);
    };
  }, []);

  return null;
}
