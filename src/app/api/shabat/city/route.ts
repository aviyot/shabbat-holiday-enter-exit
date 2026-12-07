import { cacheLife } from "next/cache";
import { NextResponse } from "next/server";
import israeliCities from "@/lib/israeliCities.json";
import type { IsraeliCityTimes } from "@/lib/types";

const cityIds = new Set(israeliCities.map((city) => city.geonameId));

interface HebcalItem {
  category: string;
  date: string;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getHebcalItems(value: unknown): HebcalItem[] {
  if (typeof value !== "object" || value === null || !("items" in value) || !Array.isArray(value.items)) {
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

function findTime(
  items: HebcalItem[],
  category: "candles" | "havdalah",
  eventDate: string,
): string | undefined {
  const candidates = items
    .filter((item) => item.category === category && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(item.date))
    .filter((item) =>
      category === "candles"
        ? item.date.slice(0, 10) <= eventDate
        : item.date.slice(0, 10) >= eventDate,
    )
    .sort((a, b) =>
      category === "candles"
        ? b.date.localeCompare(a.date)
        : a.date.localeCompare(b.date),
    );

  return candidates[0]?.date.match(/T(\d{2}:\d{2})/)?.[1];
}

async function fetchHebcalTimes(
  geonameId: number,
  eventDate: string,
): Promise<IsraeliCityTimes> {
  "use cache";
  cacheLife("hours");

  const params = new URLSearchParams({
    v: "1",
    cfg: "json",
    start: shiftDate(eventDate, -2),
    end: shiftDate(eventDate, 3),
    maj: "on",
    min: "on",
    mod: "on",
    nx: "on",
    mf: "on",
    ss: "on",
    s: "on",
    leyning: "off",
    c: "on",
    geo: "geoname",
    geonameid: String(geonameId),
    M: "on",
    i: "on",
  });
  const response = await fetch(`https://www.hebcal.com/hebcal?${params}`);
  if (!response.ok) {
    throw new Error(`Hebcal responded with status ${response.status}`);
  }

  const items = getHebcalItems(await response.json());
  const enter = findTime(items, "candles", eventDate);
  const exit = findTime(items, "havdalah", eventDate);
  if (!enter || !exit) {
    throw new Error("Hebcal did not return candle-lighting and havdalah times for this date");
  }

  return { enter, exit };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const geonameIdValue = params.get("geonameid");
  const date = params.get("date");

  if (!geonameIdValue || !/^\d+$/.test(geonameIdValue)) {
    return NextResponse.json({ error: "A valid geonameid is required" }, { status: 400 });
  }
  const geonameId = Number(geonameIdValue);
  if (!cityIds.has(geonameId)) {
    return NextResponse.json({ error: "The selected Israeli city was not found" }, { status: 404 });
  }
  if (!date || !isValidDate(date)) {
    return NextResponse.json({ error: "A valid date in YYYY-MM-DD format is required" }, { status: 400 });
  }

  try {
    return NextResponse.json(await fetchHebcalTimes(geonameId, date));
  } catch (error) {
    console.error("Failed to fetch selected city times from Hebcal", error);
    return NextResponse.json(
      { error: "לא ניתן לטעון כרגע את זמני היישוב שנבחר." },
      { status: 502 },
    );
  }
}
