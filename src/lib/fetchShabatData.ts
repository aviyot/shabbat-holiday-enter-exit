import { cacheLife } from "next/cache";
import { resolveShabatData } from "./shabatDataResolver";
import type { ShabatRecord } from "./types";

export async function fetchShabatData(): Promise<ShabatRecord[]> {
  "use cache";

  const { records, usedFallback, lastGovDate } = await resolveShabatData();
  if (usedFallback) {
    console.warn(
      `Using local Hebcal fallback for fixed cities (last data.gov.il date: ${lastGovDate ?? "none"})`,
    );
    cacheLife("days");
  } else {
    cacheLife("weeks");
  }

  return records;
}
