import { createSerwistRoute } from "@serwist/turbopack";
import { cacheLife } from "next/cache";

const workerRoute = createSerwistRoute({
  swSrc: "src/sw.ts",
  useNativeEsbuild: true,
  esbuildOptions: { sourcemap: false },
});

async function buildWorker() {
  "use cache";
  cacheLife({ revalidate: Infinity, expire: Infinity });

  const response = await workerRoute.GET(new Request("http://localhost/sw.js"), {
    params: Promise.resolve({ path: "sw.js" }),
  });
  if (!response.ok) {
    throw new Error("Failed to build the service worker");
  }
  return response.text();
}

export async function GET() {
  // Keep the existing worker URL so installed clients can update in place.
  return new Response(await buildWorker(), {
    headers: {
      "Content-Type": "application/javascript",
      "Service-Worker-Allowed": "/",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}
