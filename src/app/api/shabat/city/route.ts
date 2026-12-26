import { cacheLife } from "next/cache";
import { NextResponse } from "next/server";
import {
  findHebcalTimes,
  getHebcalItems,
  isSupportedHebcalDate,
  shiftIsoDate,
} from "@/lib/hebcal";
import israeliCities from "@/lib/israeliCities.json";
import type { IsraeliCityTimes } from "@/lib/types";

const cityIds = new Set(israeliCities.map((city) => city.geonameId));

async function fetchHebcalTimes(
  geonameId: number,
  eventDate: string,
): Promise<IsraeliCityTimes> {
  "use cache";
  cacheLife("weeks");

  const params = new URLSearchParams({
    v: "1",
    cfg: "json",
    start: shiftIsoDate(eventDate, -2),
    end: shiftIsoDate(eventDate, 3),
    maj: "on",
    leyning: "off",
    c: "on",
    geo: "geoname",
    geonameid: String(geonameId),
    M: "on",
    i: "on",
  });
  const response = await fetch(`https://www.hebcal.com/hebcal?${params}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Hebcal responded with status ${response.status}`);
  }

  const items = getHebcalItems(await response.json());
  const times = findHebcalTimes(items, eventDate);
  if (!times) {
    throw new Error("Hebcal did not return candle-lighting and havdalah times for this date");
  }

  return times;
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
  if (!date || !isSupportedHebcalDate(date)) {
    return NextResponse.json(
      { error: "A valid date in YYYY-MM-DD format within supported years is required" },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await fetchHebcalTimes(geonameId, date), {
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000",
      },
    });
  } catch (error) {
    console.error("Failed to fetch selected city times from Hebcal", error);
    return NextResponse.json(
      { error: "לא ניתן לטעון כרגע את זמני היישוב שנבחר." },
      { status: 502 },
    );
  }
}
