import type { ShabatRecord } from "./types";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Extracts the leading YYYY-MM-DD portion from a date or timestamp string. */
export function extractIsoDate(value: string): string {
  return value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? "";
}

/** Checks that a string is a valid calendar date in YYYY-MM-DD format. */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Formats a date or timestamp string as DD.MM.YYYY without timezone shifts. */
export function formatDisplayDate(dateStr: string): string {
  const iso = extractIsoDate(dateStr);
  if (!isValidIsoDate(iso)) return dateStr;
  const [yyyy, mm, dd] = iso.split("-");
  return `${dd}.${mm}.${yyyy}`;
}

/** Returns the English weekday name for a date string in UTC to avoid local TZ drift. */
export function getDayName(dateStr: string): string {
  const iso = extractIsoDate(dateStr);
  if (!isValidIsoDate(iso)) return "";
  const [yyyy, mm, dd] = iso.split("-").map(Number);
  return DAY_NAMES[new Date(Date.UTC(yyyy, mm - 1, dd)).getUTCDay()];
}

/** Returns today's calendar date (YYYY-MM-DD) in Asia/Jerusalem. */
export function getTodayInIsrael(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Finds the index of the upcoming (or current-day) event, falling back to the latest record. */
export function findUpcomingEventIndex(
  records: readonly { date: string }[],
  todayIso: string = getTodayInIsrael(),
): number {
  if (records.length === 0) return 0;
  const index = records.findIndex((r) => extractIsoDate(r.date) >= todayIso);
  return index >= 0 ? index : records.length - 1;
}

/** Returns true when every record in the list is earlier than todayIso. */
export function isDatasetExhausted(
  records: readonly { date: string }[],
  todayIso: string = getTodayInIsrael(),
): boolean {
  if (records.length === 0) return false;
  const lastDate = extractIsoDate(records[records.length - 1].date);
  return isValidIsoDate(lastDate) && lastDate < todayIso;
}

/** Runtime type guard for records returned by data.gov.il or localStorage. */
export function isShabatRecord(value: unknown): value is ShabatRecord {
  if (typeof value !== "object" || value === null) return false;
  return (
    "heb_date" in value && typeof value.heb_date === "string" &&
    "date" in value && typeof value.date === "string" &&
    isValidIsoDate(extractIsoDate(value.date)) &&
    "parasha" in value && typeof value.parasha === "string" &&
    "type" in value && typeof value.type === "string" &&
    "Jerusalem_in" in value && typeof value.Jerusalem_in === "string" &&
    "Jerusalem_out" in value && typeof value.Jerusalem_out === "string" &&
    "TelAviv_in" in value && typeof value.TelAviv_in === "string" &&
    "TelAviv_out" in value && typeof value.TelAviv_out === "string" &&
    "BeerSheva_in" in value && typeof value.BeerSheva_in === "string" &&
    "BeerSheva_out" in value && typeof value.BeerSheva_out === "string" &&
    "Hayfa_in" in value && typeof value.Hayfa_in === "string" &&
    "Hayfa_out" in value && typeof value.Hayfa_out === "string" &&
    (
      !("source" in value) ||
      value.source === undefined ||
      value.source === "gov" ||
      value.source === "hebcal"
    )
  );
}
