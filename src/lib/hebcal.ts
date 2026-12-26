import type { IsraeliCityTimes } from "./types";

export interface HebcalItem {
  category: string;
  date: string;
}

export const MIN_HEBCAL_YEAR = 2015;
export const MAX_HEBCAL_YEAR = 2040;

/** Validates that a date is a real YYYY-MM-DD calendar date within the supported year range. */
export function isSupportedHebcalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  return year >= MIN_HEBCAL_YEAR && year <= MAX_HEBCAL_YEAR;
}

/** Shifts a YYYY-MM-DD date string by the given number of UTC days. */
export function shiftIsoDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Extracts typed Hebcal calendar items from an unvalidated JSON payload. */
export function getHebcalItems(value: unknown): HebcalItem[] {
  if (
    typeof value !== "object" ||
    value === null ||
    !("items" in value) ||
    !Array.isArray(value.items)
  ) {
    throw new Error("Hebcal returned an invalid response");
  }

  return value.items.filter(
    (item): item is HebcalItem =>
      typeof item === "object" &&
      item !== null &&
      "category" in item &&
      typeof item.category === "string" &&
      "date" in item &&
      typeof item.date === "string",
  );
}

function extractHHMM(timestamp: string | undefined): string | undefined {
  return timestamp?.match(/T(\d{2}:\d{2})/)?.[1];
}

/**
 * Selects candle-lighting and havdalah times for a Shabbat or holiday day (`eventDate`).
 * Candle lighting for `eventDate` always falls on a strictly earlier calendar date
 * (preferring `eventDate - 1`), which avoids picking the next evening's candles on
 * multi-day holidays such as Rosh Hashanah.
 */
export function findHebcalTimes(
  items: readonly HebcalItem[],
  eventDate: string,
): IsraeliCityTimes | null {
  const timestamped = items.filter((item) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(item.date),
  );
  const previousDate = shiftIsoDate(eventDate, -1);

  const priorCandles = timestamped
    .filter((item) => item.category === "candles" && item.date.slice(0, 10) < eventDate)
    .sort((a, b) => b.date.localeCompare(a.date));

  const eveCandle = priorCandles.find((item) => item.date.slice(0, 10) === previousDate);
  const enter = extractHHMM((eveCandle ?? priorCandles[0])?.date);

  const havdalahCandidates = timestamped
    .filter((item) => item.category === "havdalah" && item.date.slice(0, 10) >= eventDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const exit = extractHHMM(havdalahCandidates[0]?.date);

  if (!enter || !exit) return null;
  return { enter, exit };
}
