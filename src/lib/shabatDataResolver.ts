import { shiftIsoDate } from "./hebcal.ts";
import { generateHebcalFallbackRecords } from "./hebcalFallback.ts";
import { extractIsoDate, getTodayInIsrael, isShabatRecord } from "./shabatDate.ts";
import type { ShabatRecord } from "./types.ts";

export const PRIMARY_RESOURCE_ID = "cfe1dd76-a7f8-453a-aa42-88e5db30d567";
export const FALLBACK_PACKAGE_ID = "my_dataset";
export const NEAR_EXPIRY_DAYS = 30;
export const FALLBACK_HORIZON_DAYS = 365;
export const OUTAGE_LOOKBACK_DAYS = 14;
export const MAX_DISCOVERY_RESOURCES = 5;

const DATA_GOV_BASE = "https://data.gov.il/api/3/action";

export interface ResolveShabatDataOptions {
  fetchFn?: typeof fetch;
  todayIso?: string;
  generateFallback?: typeof generateHebcalFallbackRecords;
}

export interface ResolveShabatDataResult {
  records: ShabatRecord[];
  usedFallback: boolean;
  lastGovDate: string | null;
}

function getLatestIsoDate(records: readonly ShabatRecord[]): string | null {
  let latest: string | null = null;
  for (const record of records) {
    const iso = extractIsoDate(record.date);
    if (iso && (latest === null || iso > latest)) {
      latest = iso;
    }
  }
  return latest;
}

function sortRecords(records: readonly ShabatRecord[]): ShabatRecord[] {
  return [...records].sort((a, b) =>
    extractIsoDate(a.date).localeCompare(extractIsoDate(b.date)),
  );
}

function mergeByDate(
  base: readonly ShabatRecord[],
  overlay: readonly ShabatRecord[],
): ShabatRecord[] {
  const byDate = new Map<string, ShabatRecord>();
  for (const record of base) {
    const iso = extractIsoDate(record.date);
    if (iso) byDate.set(iso, record);
  }
  for (const record of overlay) {
    const iso = extractIsoDate(record.date);
    if (iso) byDate.set(iso, record);
  }
  return sortRecords([...byDate.values()]);
}

async function fetchJson(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<unknown> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`data.gov.il responded with status ${res.status} for ${url}`);
  }
  return res.json();
}

function parseDatastoreRecords(json: unknown, resourceId: string): ShabatRecord[] {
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
    throw new Error(`data.gov.il returned an invalid response for resource ${resourceId}`);
  }

  const rawRecords = json.result.records;
  if (
    "total" in json.result &&
    typeof json.result.total === "number" &&
    json.result.total > rawRecords.length
  ) {
    console.warn(
      `data.gov.il resource ${resourceId} returned ${rawRecords.length} of ${json.result.total} records`,
    );
  }

  const validRecords = rawRecords.filter(isShabatRecord).map((record) => ({
    ...record,
    source: "gov" as const,
  }));
  if (validRecords.length < rawRecords.length) {
    console.warn(
      `Skipped ${rawRecords.length - validRecords.length} invalid records from data.gov.il resource ${resourceId}`,
    );
  }
  return sortRecords(validRecords);
}

interface CkanResourceSummary {
  id: string;
  datastore_active?: boolean;
  last_modified?: string | null;
  created?: string | null;
}

function parsePackageResources(json: unknown): CkanResourceSummary[] {
  if (
    typeof json !== "object" ||
    json === null ||
    !("success" in json) ||
    json.success !== true ||
    !("result" in json) ||
    typeof json.result !== "object" ||
    json.result === null ||
    !("resources" in json.result) ||
    !Array.isArray(json.result.resources)
  ) {
    return [];
  }

  const resources: CkanResourceSummary[] = [];
  for (const item of json.result.resources) {
    if (
      typeof item === "object" &&
      item !== null &&
      "id" in item &&
      typeof item.id === "string"
    ) {
      resources.push({
        id: item.id,
        datastore_active:
          "datastore_active" in item ? Boolean(item.datastore_active) : false,
        last_modified:
          "last_modified" in item && typeof item.last_modified === "string"
            ? item.last_modified
            : null,
        created:
          "created" in item && typeof item.created === "string"
            ? item.created
            : null,
      });
    }
  }
  return resources;
}

async function discoverNewerGovRecords(
  fetchFn: typeof fetch,
  existingRecords: ShabatRecord[],
): Promise<ShabatRecord[]> {
  let packageId = FALLBACK_PACKAGE_ID;
  try {
    const resourceJson = await fetchJson(
      fetchFn,
      `${DATA_GOV_BASE}/resource_show?id=${encodeURIComponent(PRIMARY_RESOURCE_ID)}`,
      8_000,
    );
    if (
      typeof resourceJson === "object" &&
      resourceJson !== null &&
      "success" in resourceJson &&
      resourceJson.success === true &&
      "result" in resourceJson &&
      typeof resourceJson.result === "object" &&
      resourceJson.result !== null &&
      "package_id" in resourceJson.result &&
      typeof resourceJson.result.package_id === "string" &&
      resourceJson.result.package_id.length > 0
    ) {
      packageId = resourceJson.result.package_id;
    }
  } catch (error) {
    console.warn("Failed to read package_id via resource_show; using default", error);
  }

  const packageJson = await fetchJson(
    fetchFn,
    `${DATA_GOV_BASE}/package_show?id=${encodeURIComponent(packageId)}`,
    8_000,
  );
  const candidates = parsePackageResources(packageJson)
    .filter((res) => res.datastore_active === true && res.id !== PRIMARY_RESOURCE_ID)
    .sort((a, b) =>
      (b.last_modified || b.created || "").localeCompare(
        a.last_modified || a.created || "",
      ),
    )
    .slice(0, MAX_DISCOVERY_RESOURCES);

  let merged = existingRecords;
  for (const candidate of candidates) {
    try {
      const json = await fetchJson(
        fetchFn,
        `${DATA_GOV_BASE}/datastore_search?resource_id=${encodeURIComponent(candidate.id)}&limit=9999`,
        10_000,
      );
      const discovered = parseDatastoreRecords(json, candidate.id);
      if (discovered.length > 0) {
        merged = mergeByDate(merged, discovered);
      }
    } catch (error) {
      console.warn(
        `Failed to fetch candidate data.gov.il resource ${candidate.id}`,
        error,
      );
    }
  }
  return merged;
}

/**
 * Loads official Shabbat/holiday times from data.gov.il, checks for a newer
 * datastore resource if the primary one is missing or nearing expiry, and falls
 * back to local `@hebcal/core` generation for uncovered future dates.
 */
export async function resolveShabatData(
  options: ResolveShabatDataOptions = {},
): Promise<ResolveShabatDataResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const todayIso = options.todayIso ?? getTodayInIsrael();
  const generateFallback = options.generateFallback ?? generateHebcalFallbackRecords;

  let govRecords: ShabatRecord[] = [];
  try {
    const primaryJson = await fetchJson(
      fetchFn,
      `${DATA_GOV_BASE}/datastore_search?resource_id=${encodeURIComponent(PRIMARY_RESOURCE_ID)}&limit=9999`,
      10_000,
    );
    govRecords = parseDatastoreRecords(primaryJson, PRIMARY_RESOURCE_ID);
  } catch (error) {
    console.warn("Failed to fetch primary data.gov.il resource", error);
  }

  const nearExpiryBoundary = shiftIsoDate(todayIso, NEAR_EXPIRY_DAYS);
  let lastGovDate = getLatestIsoDate(govRecords);

  if (govRecords.length === 0 || !lastGovDate || lastGovDate < nearExpiryBoundary) {
    try {
      govRecords = await discoverNewerGovRecords(fetchFn, govRecords);
      lastGovDate = getLatestIsoDate(govRecords);
    } catch (error) {
      console.warn("Failed to discover newer data.gov.il resources", error);
    }
  }

  const targetEndIso = shiftIsoDate(todayIso, FALLBACK_HORIZON_DAYS);

  if (govRecords.length === 0) {
    const fallbackStart = shiftIsoDate(todayIso, -OUTAGE_LOOKBACK_DAYS);
    const fallbackRecords = sortRecords(generateFallback(fallbackStart, targetEndIso));
    if (fallbackRecords.length === 0) {
      throw new Error("Both data.gov.il and Hebcal fallback returned no Shabbat records");
    }
    return {
      records: fallbackRecords,
      usedFallback: true,
      lastGovDate: null,
    };
  }

  if (!lastGovDate || lastGovDate < nearExpiryBoundary) {
    const fallbackStart = lastGovDate
      ? shiftIsoDate(lastGovDate, 1)
      : shiftIsoDate(todayIso, -OUTAGE_LOOKBACK_DAYS);
    const fallbackRecords = generateFallback(fallbackStart, targetEndIso);
    // Keep gov records authoritative for any overlapping date.
    const merged = mergeByDate(fallbackRecords, govRecords);
    return {
      records: merged,
      usedFallback: fallbackRecords.length > 0,
      lastGovDate,
    };
  }

  return {
    records: sortRecords(govRecords),
    usedFallback: false,
    lastGovDate,
  };
}
