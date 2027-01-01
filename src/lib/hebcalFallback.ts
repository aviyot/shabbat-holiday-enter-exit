import {
  CandleLightingEvent,
  HDate,
  HavdalahEvent,
  HebrewCalendar,
  Location,
  TimedEvent,
  type Event,
} from "@hebcal/core";
import { findHebcalTimes, shiftIsoDate, type HebcalItem } from "./hebcal.ts";
import { isValidIsoDate } from "./shabatDate.ts";
import type { ShabatRecord } from "./types.ts";

const HEBCAL_LOCALE = "he-x-NoNikud";
const HAVDALAH_DEG = 8.5;

type FixedCityKey = "Jerusalem" | "TelAviv" | "BeerSheva" | "Hayfa";

interface FixedCityConfig {
  key: FixedCityKey;
  location: Location;
  candleLightingMins: number;
}

function requireLocation(name: string): Location {
  const location = Location.lookup(name);
  if (!location) {
    throw new Error(`Hebcal Location.lookup("${name}") returned undefined`);
  }
  return location;
}

const FIXED_CITIES: readonly FixedCityConfig[] = [
  { key: "Jerusalem", location: requireLocation("Jerusalem"), candleLightingMins: 40 },
  { key: "TelAviv", location: requireLocation("Tel Aviv"), candleLightingMins: 20 },
  { key: "BeerSheva", location: requireLocation("Beer Sheva"), candleLightingMins: 20 },
  { key: "Hayfa", location: requireLocation("Haifa"), candleLightingMins: 30 },
];

const israelDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatIsraelDateTime(date: Date): string {
  const parts = israelDateTimeFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function parseLocalDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function hdateToIso(hdate: HDate): string {
  const g = hdate.greg();
  const y = String(g.getFullYear()).padStart(4, "0");
  const m = String(g.getMonth() + 1).padStart(2, "0");
  const d = String(g.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function extractTimedItems(events: readonly Event[]): HebcalItem[] {
  const items: HebcalItem[] = [];
  for (const ev of events) {
    if (ev instanceof CandleLightingEvent) {
      items.push({ category: "candles", date: formatIsraelDateTime(ev.eventTime) });
    } else if (ev instanceof HavdalahEvent) {
      items.push({ category: "havdalah", date: formatIsraelDateTime(ev.eventTime) });
    }
  }
  return items;
}

function formatCholHaMoedLabel(ev: Event): string {
  const base = ev.basename();
  if (base === "Pesach") return "שבת חול המועד פסח";
  if (base === "Sukkot") return "שבת חול המועד סוכות";
  return `שבת ${ev.render(HEBCAL_LOCALE)}`;
}

interface EventMeta {
  hdate: HDate;
  type: string;
  parasha: string;
}

/**
 * Generates Shabbat and major Israeli holiday records for the four fixed cities
 * using `@hebcal/core` locally (no network requests).
 */
export function generateHebcalFallbackRecords(
  startIso: string,
  endIso: string,
): ShabatRecord[] {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso) || startIso > endIso) {
    return [];
  }

  const start = parseLocalDate(shiftIsoDate(startIso, -3));
  const end = parseLocalDate(shiftIsoDate(endIso, 3));

  const jerusalemEvents = HebrewCalendar.calendar({
    start,
    end,
    il: true,
    candlelighting: true,
    sedrot: true,
    location: FIXED_CITIES[0].location,
    candleLightingMins: FIXED_CITIES[0].candleLightingMins,
    havdalahDeg: HAVDALAH_DEG,
    locale: HEBCAL_LOCALE,
  });

  const timedByCity: Record<FixedCityKey, HebcalItem[]> = {
    Jerusalem: extractTimedItems(jerusalemEvents),
    TelAviv: [],
    BeerSheva: [],
    Hayfa: [],
  };

  for (const city of FIXED_CITIES.slice(1)) {
    const cityEvents = HebrewCalendar.calendar({
      start,
      end,
      il: true,
      candlelighting: true,
      sedrot: false,
      noHolidays: false,
      location: city.location,
      candleLightingMins: city.candleLightingMins,
      havdalahDeg: HAVDALAH_DEG,
    });
    timedByCity[city.key] = extractTimedItems(cityEvents);
  }

  // Group non-timed metadata events by Gregorian ISO date within [startIso, endIso].
  const eventsByDate = new Map<string, Event[]>();
  for (const ev of jerusalemEvents) {
    if (ev instanceof TimedEvent) continue;
    const iso = hdateToIso(ev.getDate());
    if (iso < startIso || iso > endIso) continue;
    const list = eventsByDate.get(iso);
    if (list) {
      list.push(ev);
    } else {
      eventsByDate.set(iso, [ev]);
    }
  }

  const metaByDate = new Map<string, EventMeta>();
  for (const [iso, dayEvents] of eventsByDate) {
    const hdate = dayEvents[0].getDate();
    const dow = hdate.getDay();

    const chagEv = dayEvents.find((ev) => ev.hasFlag("CHAG"));
    if (chagEv) {
      const holidayName = chagEv.render(HEBCAL_LOCALE).replace(/\s+\d{4}$/, "");
      metaByDate.set(iso, {
        hdate,
        type: dow === 6 ? "שבת חג" : "חג",
        parasha: holidayName,
      });
      continue;
    }

    if (dow === 6) {
      const parshaEv = dayEvents.find((ev) => ev.hasFlag("PARSHA_HASHAVUA"));
      if (parshaEv) {
        metaByDate.set(iso, {
          hdate,
          type: "שבת",
          parasha: parshaEv.render(HEBCAL_LOCALE).replace(/^פרשת\s+/, ""),
        });
        continue;
      }

      const cholEv = dayEvents.find((ev) => ev.hasFlag("CHOL_HAMOED"));
      if (cholEv) {
        metaByDate.set(iso, {
          hdate,
          type: "שבת חג",
          parasha: formatCholHaMoedLabel(cholEv),
        });
      }
    }
  }

  const sortedDates = [...metaByDate.keys()].sort();
  const records: ShabatRecord[] = [];

  for (const eventDate of sortedDates) {
    const meta = metaByDate.get(eventDate);
    if (!meta) continue;

    const windowStart = shiftIsoDate(eventDate, -2);
    const windowEnd = shiftIsoDate(eventDate, 3);

    const resolveCity = (key: FixedCityKey) => {
      const windowItems = timedByCity[key].filter((item) => {
        const d = item.date.slice(0, 10);
        return d >= windowStart && d <= windowEnd;
      });
      return findHebcalTimes(windowItems, eventDate);
    };

    const jerusalem = resolveCity("Jerusalem");
    const telAviv = resolveCity("TelAviv");
    const beerSheva = resolveCity("BeerSheva");
    const hayfa = resolveCity("Hayfa");

    if (!jerusalem || !telAviv || !beerSheva || !hayfa) {
      continue;
    }

    records.push({
      heb_date: meta.hdate.renderGematriya(true),
      date: `${eventDate} 00:00:00`,
      parasha: meta.parasha,
      type: meta.type,
      Jerusalem_in: `${jerusalem.enter}:00`,
      Jerusalem_out: `${jerusalem.exit}:00`,
      TelAviv_in: `${telAviv.enter}:00`,
      TelAviv_out: `${telAviv.exit}:00`,
      BeerSheva_in: `${beerSheva.enter}:00`,
      BeerSheva_out: `${beerSheva.exit}:00`,
      Hayfa_in: `${hayfa.enter}:00`,
      Hayfa_out: `${hayfa.exit}:00`,
      source: "hebcal",
    });
  }

  return records;
}
