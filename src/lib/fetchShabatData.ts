import { cacheLife } from "next/cache";
import { extractIsoDate, isShabatRecord } from "./shabatDate";
import type { ShabatRecord } from "./types";

const API_URL =
  "https://data.gov.il/api/3/action/datastore_search?resource_id=cfe1dd76-a7f8-453a-aa42-88e5db30d567&limit=9999";

export async function fetchShabatData(): Promise<ShabatRecord[]> {
  "use cache";
  cacheLife("weeks");

  const res = await fetch(API_URL, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("Failed to fetch from data.gov.il");

  const json: unknown = await res.json();
  if (
    typeof json !== "object" ||
    json === null ||
    !("success" in json) ||
    json.success !== true ||
    !("result" in json) ||
    typeof json.result !== "object" ||
    json.result === null ||
    !("records" in json.result) ||
    !Array.isArray(json.result.records)
  ) {
    throw new Error("data.gov.il returned an invalid response");
  }

  const rawRecords = json.result.records;
  if ("total" in json.result && typeof json.result.total === "number" && json.result.total > rawRecords.length) {
    console.warn(`data.gov.il returned ${rawRecords.length} of ${json.result.total} records`);
  }

  const validRecords = rawRecords.filter(isShabatRecord);
  if (validRecords.length === 0) {
    throw new Error("data.gov.il returned no valid Shabbat records");
  }
  if (validRecords.length < rawRecords.length) {
    console.warn(`Skipped ${rawRecords.length - validRecords.length} invalid records from data.gov.il`);
  }

  return validRecords.sort((a, b) =>
    extractIsoDate(a.date).localeCompare(extractIsoDate(b.date)),
  );
}
