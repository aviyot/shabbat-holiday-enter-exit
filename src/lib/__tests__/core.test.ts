import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractIsoDate,
  findUpcomingEventIndex,
  formatDisplayDate,
  getDayName,
  isDatasetExhausted,
  isShabatRecord,
  isValidIsoDate,
} from "../shabatDate.ts";
import { findBySlug, toEventSlug } from "../eventSlug.ts";
import {
  findHebcalTimes,
  getHebcalItems,
  isSupportedHebcalDate,
  shiftIsoDate,
} from "../hebcal.ts";
import { formatHM } from "../hm.ts";
import { toHebWeek } from "../hebWeek.ts";
import type { ShabatRecord } from "../types.ts";

function makeRecord(overrides: Partial<ShabatRecord> = {}): ShabatRecord {
  return {
    heb_date: "כ\"ג טבת ה'תשפ\"ז",
    date: "2027-01-02 00:00:00",
    parasha: "שמות",
    type: "שבת",
    Jerusalem_in: "16:08:00",
    Jerusalem_out: "17:27:00",
    TelAviv_in: "16:28:00",
    TelAviv_out: "17:28:00",
    BeerSheva_in: "16:29:00",
    BeerSheva_out: "17:29:00",
    Hayfa_in: "16:17:00",
    Hayfa_out: "17:26:00",
    ...overrides,
  };
}

describe("shabatDate helpers", () => {
  it("extracts ISO dates from space-separated timestamps", () => {
    assert.equal(extractIsoDate("2019-09-30 00:00:00"), "2019-09-30");
    assert.equal(extractIsoDate("2026-12-26T09:19:44+02:00"), "2026-12-26");
    assert.equal(extractIsoDate("not-a-date"), "");
  });

  it("validates calendar dates including leap days", () => {
    assert.equal(isValidIsoDate("2024-02-29"), true);
    assert.equal(isValidIsoDate("2025-02-29"), false);
    assert.equal(isValidIsoDate("2026-02-30"), false);
    assert.equal(isValidIsoDate("2026-13-01"), false);
    assert.equal(isValidIsoDate("2026-1-5"), false);
  });

  it("formats display dates as DD.MM.YYYY", () => {
    assert.equal(formatDisplayDate("2019-09-30 00:00:00"), "30.09.2019");
    assert.equal(formatDisplayDate("2027-01-02"), "02.01.2027");
    assert.equal(formatDisplayDate("invalid"), "invalid");
  });

  it("computes weekday names safely in UTC", () => {
    assert.equal(getDayName("2019-09-30 00:00:00"), "Monday");
    assert.equal(getDayName("2026-12-26 00:00:00"), "Saturday");
    assert.equal(getDayName("2026-04-02 00:00:00"), "Thursday");
    assert.equal(getDayName("bad"), "");
  });

  it("finds upcoming event index mid-week, on the day itself, and when exhausted", () => {
    const records = [
      { date: "2026-12-12 00:00:00" },
      { date: "2026-12-19 00:00:00" },
      { date: "2026-12-26 00:00:00" },
      { date: "2027-01-02 00:00:00" },
    ];

    assert.equal(findUpcomingEventIndex([], "2026-12-26"), 0);
    assert.equal(findUpcomingEventIndex(records, "2026-12-20"), 2);
    assert.equal(findUpcomingEventIndex(records, "2026-12-26"), 2);
    assert.equal(findUpcomingEventIndex(records, "2027-01-10"), 3);

    assert.equal(isDatasetExhausted([], "2027-01-10"), false);
    assert.equal(isDatasetExhausted(records, "2027-01-02"), false);
    assert.equal(isDatasetExhausted(records, "2027-01-03"), true);
  });

  it("validates ShabatRecord shape at runtime", () => {
    assert.equal(isShabatRecord(makeRecord()), true);
    assert.equal(isShabatRecord(makeRecord({ source: undefined })), true);
    assert.equal(isShabatRecord(makeRecord({ source: "gov" })), true);
    assert.equal(isShabatRecord(makeRecord({ source: "hebcal" })), true);
    assert.equal(
      isShabatRecord({ ...makeRecord(), source: "unknown" }),
      false,
    );
    assert.equal(isShabatRecord({ ...makeRecord(), source: 42 }), false);
    assert.equal(isShabatRecord(makeRecord({ date: "2026-02-30 00:00:00" })), false);
    assert.equal(isShabatRecord(null), false);
    assert.equal(isShabatRecord({ ...makeRecord(), Hayfa_out: 123 }), false);
  });
});

describe("eventSlug helpers", () => {
  it("generates unique slugs for Rosh Hashanah days and Jan/Dec parashot", () => {
    const rh1 = makeRecord({ type: "חג", parasha: "ראש השנה", date: "2024-10-03 00:00:00" });
    const rh2 = makeRecord({ type: "חג", parasha: "ראש השנה", date: "2024-10-04 00:00:00" });
    const vayechiJan = makeRecord({ type: "שבת", parasha: "ויחי", date: "2023-01-07 00:00:00" });
    const vayechiDec = makeRecord({ type: "שבת", parasha: "ויחי", date: "2023-12-30 00:00:00" });
    const list = [rh1, rh2, vayechiJan, vayechiDec];

    assert.equal(toEventSlug(rh1), "חג-ראש השנה-2024-10-03");
    assert.equal(toEventSlug(rh2), "חג-ראש השנה-2024-10-04");
    assert.notEqual(toEventSlug(vayechiJan), toEventSlug(vayechiDec));

    assert.equal(findBySlug(list, toEventSlug(rh2)), 1);
    assert.equal(findBySlug(list, toEventSlug(vayechiDec)), 3);
    // Legacy year-only slug fallback
    assert.equal(findBySlug(list, "חג-ראש השנה-2024"), 0);
    assert.equal(findBySlug(list, "missing-slug"), -1);
  });
});

describe("hebcal helpers", () => {
  it("enforces supported Hebcal date range", () => {
    assert.equal(isSupportedHebcalDate("2015-01-01"), true);
    assert.equal(isSupportedHebcalDate("2040-12-31"), true);
    assert.equal(isSupportedHebcalDate("0001-01-01"), false);
    assert.equal(isSupportedHebcalDate("2014-12-31"), false);
    assert.equal(isSupportedHebcalDate("2099-01-01"), false);
    assert.equal(isSupportedHebcalDate("2026-02-30"), false);
  });

  it("shifts ISO dates across month and year boundaries", () => {
    assert.equal(shiftIsoDate("2027-01-01", -1), "2026-12-31");
    assert.equal(shiftIsoDate("2024-02-28", 1), "2024-02-29");
  });

  it("validates Hebcal JSON payload shape", () => {
    assert.throws(() => getHebcalItems(null));
    assert.throws(() => getHebcalItems({}));
    assert.deepEqual(
      getHebcalItems({
        items: [
          { category: "candles", date: "2026-12-25T16:15:00+02:00" },
          { invalid: true },
        ],
      }),
      [{ category: "candles", date: "2026-12-25T16:15:00+02:00" }],
    );
  });

  it("selects accurate candles and havdalah for Rosh Hashanah and Shabbat Shuva", () => {
    const rh2024Items = [
      { category: "candles", date: "2024-10-02T18:04:00+03:00" },
      { category: "candles", date: "2024-10-03T18:59:00+03:00" },
      { category: "candles", date: "2024-10-04T18:01:00+03:00" },
      { category: "havdalah", date: "2024-10-05T18:56:00+03:00" },
    ];

    assert.deepEqual(findHebcalTimes(rh2024Items, "2024-10-03"), {
      enter: "18:04",
      exit: "18:56",
    });
    assert.deepEqual(findHebcalTimes(rh2024Items, "2024-10-04"), {
      enter: "18:59",
      exit: "18:56",
    });
    assert.deepEqual(findHebcalTimes(rh2024Items, "2024-10-05"), {
      enter: "18:01",
      exit: "18:56",
    });
  });

  it("selects accurate candles and havdalah for Pesach on Friday 2026-04-02", () => {
    const pesach2026Items = [
      { category: "candles", date: "2026-04-01T18:40:00+03:00" },
      { category: "havdalah", date: "2026-04-02T19:38:00+03:00" },
      { category: "candles", date: "2026-04-03T18:41:00+03:00" },
      { category: "havdalah", date: "2026-04-04T19:39:00+03:00" },
    ];

    assert.deepEqual(findHebcalTimes(pesach2026Items, "2026-04-02"), {
      enter: "18:40",
      exit: "19:38",
    });
    assert.deepEqual(findHebcalTimes(pesach2026Items, "2026-04-04"), {
      enter: "18:41",
      exit: "19:39",
    });
  });

  it("returns null when candles or havdalah are missing", () => {
    assert.equal(
      findHebcalTimes([{ category: "candles", date: "2026-12-25T16:15:00+02:00" }], "2026-12-26"),
      null,
    );
    assert.equal(
      findHebcalTimes([{ category: "havdalah", date: "2026-12-26T17:15:00+02:00" }], "2026-12-26"),
      null,
    );
  });
});

describe("formatting helpers", () => {
  it("formats HH:MM from time strings", () => {
    assert.equal(formatHM("18:30:00"), "18:30");
    assert.equal(formatHM("06:05"), "06:05");
  });

  it("translates weekday names to Hebrew", () => {
    assert.equal(toHebWeek("Sunday"), "ראשון");
    assert.equal(toHebWeek("Friday"), "שישי");
    assert.equal(toHebWeek("Saturday"), "שבת");
    assert.equal(toHebWeek("Unknown"), "Unknown");
  });
});
