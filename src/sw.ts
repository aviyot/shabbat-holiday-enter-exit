/// <reference lib="webworker" />

import { defaultCache } from "@serwist/turbopack/worker";
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  Serwist,
  type PrecacheEntry,
  type SerwistGlobalConfig,
} from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const pagesCache = "shabat-pages";
const cityTimesCache = "shabat-city-times";
const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ request, sameOrigin }) => sameOrigin && request.mode === "navigate",
      handler: new NetworkFirst({
        cacheName: pagesCache,
        networkTimeoutSeconds: 10,
        matchOptions: { ignoreSearch: true },
        plugins: [
          new ExpirationPlugin({
            maxEntries: 32,
            maxAgeSeconds: THIRTY_DAYS_SECONDS,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      matcher: ({ sameOrigin, url: { pathname } }) =>
        sameOrigin && pathname === "/api/shabat/city",
      handler: new CacheFirst({
        cacheName: cityTimesCache,
        plugins: [
          new ExpirationPlugin({
            maxEntries: 128,
            maxAgeSeconds: THIRTY_DAYS_SECONDS,
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const url = new URL("/", self.location.origin).href;
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok || response.redirected) {
        throw new Error(`Failed to cache the start page: ${response.status}`);
      }
      const cache = await caches.open(pagesCache);
      await cache.put(url, response);
    } catch (error) {
      console.error("Failed to prepare the offline start page", error);
    } finally {
      clearTimeout(timeout);
    }
  })());
});
