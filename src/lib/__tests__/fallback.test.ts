import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateHebcalFallbackRecords } from "../hebcalFallback.ts";
import {
  PRIMARY_RESOURCE_ID,
  resolveShabatData,
} from "../shabatDataResolver.ts";
import { extractIsoDate, isShabatRecord } from "../shabatDate.ts";
import type { ShabatRecord } from "../types.ts";

function makeGovRecord(isoDate: string, overrides: Partial<ShabatRecord> = {}): ShabatRecord {
  return {
    heb_date: "כ\"ג טבת ה'תשפ\"ז",
    date: `${isoDate} 00:00:00`,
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function datastoreBody(records: ShabatRecord[]) {
  return {
    success: true,
    result: {
      total: records.length,
      records,
    },
  };
}

describe("generateHebcalFallbackRecords", () => {
  it("generates valid Shabbat and Israeli holiday records across a full year", () => {
    const records = generateHebcalFallbackRecords("2026-09-01", "2027-08-31");
    assert.ok(records.length >= 55, `Expected at least 55 events, got ${records.length}`);

    for (const record of records) {
      assert.equal(isShabatRecord(record), true);
      assert.equal(record.source, "hebcal");
      assert.match(record.Jerusalem_in, /^\d{2}:\d{2}:00$/);
      assert.match(record.Jerusalem_out, /^\d{2}:\d{2}:00$/);
      assert.match(record.TelAviv_in, /^\d{2}:\d{2}:00$/);
      assert.match(record.BeerSheva_in, /^\d{2}:\d{2}:00$/);
      assert.match(record.Hayfa_in, /^\d{2}:\d{2}:00$/);
      assert.ok(record.heb_date.length > 0);
      assert.equal(/[\u0591-\u05c7]/.test(record.heb_date), false, `Unexpected nikud in ${record.heb_date}`);
    }

    const byDate = new Map(records.map((r) => [extractIsoDate(r.date), r]));

    // Regular Shabbat: Parashat Shemot 2027-01-02
    const shemot = byDate.get("2027-01-02");
    assert.ok(shemot, "Expected Parashat Shemot on 2027-01-02");
    assert.equal(shemot.type, "שבת");
    assert.equal(shemot.parasha, "שמות");
    assert.ok(
      shemot.Jerusalem_in < shemot.Hayfa_in && shemot.Hayfa_in < shemot.TelAviv_in,
      `Expected Jerusalem (${shemot.Jerusalem_in}) < Haifa (${shemot.Hayfa_in}) < Tel Aviv (${shemot.TelAviv_in})`,
    );

    // Major Israeli holidays in 5787 (Sep 2026 - Jun 2027)
    const rh1 = byDate.get("2026-09-12");
    assert.ok(rh1, "Expected Rosh Hashanah I");
    assert.equal(rh1.parasha, "ראש השנה");
    assert.equal(/\d{4}/.test(rh1.parasha), false);

    const rh2 = byDate.get("2026-09-13");
    assert.ok(rh2, "Expected Rosh Hashanah II");

    const yk = byDate.get("2026-09-21");
    assert.ok(yk, "Expected Yom Kippur");
    assert.equal(yk.parasha, "יום כיפור");

    const sukkot1 = byDate.get("2026-09-26");
    assert.ok(sukkot1, "Expected Sukkot I");
    assert.equal(sukkot1.type, "שבת חג");

    const shmini = byDate.get("2026-10-03");
    assert.ok(shmini, "Expected Shmini Atzeret");
    assert.equal(shmini.type, "שבת חג");

    const pesach1 = byDate.get("2027-04-22");
    assert.ok(pesach1, "Expected Pesach I");
    assert.equal(pesach1.type, "חג");

    const pesachChol = byDate.get("2027-04-24");
    assert.ok(pesachChol, "Expected Shabbat Chol HaMoed Pesach");
    assert.equal(pesachChol.type, "שבת חג");
    assert.equal(pesachChol.parasha, "שבת חול המועד פסח");

    const pesach7 = byDate.get("2027-04-28");
    assert.ok(pesach7, "Expected Pesach VII");
    assert.equal(pesach7.type, "חג");

    const shavuot = byDate.get("2027-06-11");
    assert.ok(shavuot, "Expected Shavuot");
    assert.equal(shavuot.type, "חג");
  });

  it("returns empty array for invalid or inverted date ranges", () => {
    assert.deepEqual(generateHebcalFallbackRecords("2027-05-01", "2027-04-01"), []);
    assert.deepEqual(generateHebcalFallbackRecords("invalid", "2027-04-01"), []);
  });
});

describe("resolveShabatData", () => {
  it("uses only primary gov data when it covers at least 30 days ahead", async () => {
    const calledUrls: string[] = [];
    const govRecords = [
      makeGovRecord("2026-12-26"),
      makeGovRecord("2027-02-06"),
    ];

    const result = await resolveShabatData({
      todayIso: "2026-12-31",
      fetchFn: async (input) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes(`resource_id=${PRIMARY_RESOURCE_ID}`)) {
          return jsonResponse(datastoreBody(govRecords));
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
      generateFallback: () => {
        throw new Error("Should not call Hebcal fallback");
      },
    });

    assert.equal(calledUrls.length, 1);
    assert.equal(result.usedFallback, false);
    assert.equal(result.lastGovDate, "2027-02-06");
    assert.equal(result.records.length, 2);
    assert.ok(result.records.every((r) => r.source === "gov"));
  });

  it("auto-discovers a newer CKAN datastore resource when primary is exhausted", async () => {
    const primaryRecords = [makeGovRecord("2026-12-26")];
    const newerRecords = [makeGovRecord("2027-01-02"), makeGovRecord("2027-03-06")];
    const calledUrls: string[] = [];

    const result = await resolveShabatData({
      todayIso: "2026-12-31",
      fetchFn: async (input) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes(`resource_id=${PRIMARY_RESOURCE_ID}`)) {
          return jsonResponse(datastoreBody(primaryRecords));
        }
        if (url.includes("resource_show")) {
          return jsonResponse({
            success: true,
            result: { package_id: "shabbat-dataset" },
          });
        }
        if (url.includes("package_show?id=shabbat-dataset")) {
          return jsonResponse({
            success: true,
            result: {
              resources: [
                {
                  id: PRIMARY_RESOURCE_ID,
                  datastore_active: true,
                  last_modified: "2026-01-01T00:00:00",
                },
                {
                  id: "newer-resource-id",
                  datastore_active: true,
                  last_modified: "2026-12-15T00:00:00",
                },
                {
                  id: "inactive-csv",
                  datastore_active: false,
                  last_modified: "2026-12-20T00:00:00",
                },
              ],
            },
          });
        }
        if (url.includes("resource_id=newer-resource-id")) {
          return jsonResponse(datastoreBody(newerRecords));
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
      generateFallback: () => {
        throw new Error("Should not call Hebcal fallback when newer gov resource covers future");
      },
    });

    assert.equal(result.usedFallback, false);
    assert.equal(result.lastGovDate, "2027-03-06");
    assert.deepEqual(
      result.records.map((r) => extractIsoDate(r.date)),
      ["2026-12-26", "2027-01-02", "2027-03-06"],
    );
    assert.ok(result.records.every((r) => r.source === "gov"));
    assert.equal(calledUrls.some((u) => u.includes("inactive-csv")), false);
  });

  it("appends Hebcal fallback when primary is exhausted and no newer resource exists", async () => {
    const primaryRecords = [makeGovRecord("2026-12-26")];
    let fallbackRange: [string, string] | null = null;

    const result = await resolveShabatData({
      todayIso: "2026-12-31",
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes(`resource_id=${PRIMARY_RESOURCE_ID}`)) {
          return jsonResponse(datastoreBody(primaryRecords));
        }
        if (url.includes("resource_show")) {
          return jsonResponse({ success: true, result: { package_id: "my_dataset" } });
        }
        if (url.includes("package_show")) {
          return jsonResponse({ success: true, result: { resources: [] } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
      generateFallback: (start, end) => {
        fallbackRange = [start, end];
        return [
          makeGovRecord("2026-12-26", { source: "hebcal", parasha: "SHOULD_NOT_WIN" }),
          makeGovRecord("2027-01-02", { source: "hebcal" }),
        ];
      },
    });

    assert.deepEqual(fallbackRange, ["2026-12-27", "2027-12-31"]);
    assert.equal(result.usedFallback, true);
    assert.equal(result.lastGovDate, "2026-12-26");
    assert.equal(result.records.length, 2);
    assert.equal(result.records[0].source, "gov");
    assert.equal(result.records[1].source, "hebcal");
  });

  it("appends Hebcal fallback when primary is within 30 days of expiring", async () => {
    const primaryRecords = [makeGovRecord("2027-01-16")];
    let fallbackRange: [string, string] | null = null;

    const result = await resolveShabatData({
      todayIso: "2026-12-31",
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes(`resource_id=${PRIMARY_RESOURCE_ID}`)) {
          return jsonResponse(datastoreBody(primaryRecords));
        }
        return jsonResponse({ success: true, result: { resources: [] } });
      },
      generateFallback: (start, end) => {
        fallbackRange = [start, end];
        return [makeGovRecord("2027-01-23", { source: "hebcal" })];
      },
    });

    assert.deepEqual(fallbackRange, ["2027-01-17", "2027-12-31"]);
    assert.equal(result.usedFallback, true);
    assert.equal(result.lastGovDate, "2027-01-16");
    assert.deepEqual(
      result.records.map((r) => [extractIsoDate(r.date), r.source]),
      [
        ["2027-01-16", "gov"],
        ["2027-01-23", "hebcal"],
      ],
    );
  });

  it("falls back entirely to Hebcal when data.gov.il is unreachable", async () => {
    let fallbackRange: [string, string] | null = null;

    const result = await resolveShabatData({
      todayIso: "2026-12-31",
      fetchFn: async () => jsonResponse({ error: "Service unavailable" }, 503),
      generateFallback: (start, end) => {
        fallbackRange = [start, end];
        return [makeGovRecord("2027-01-02", { source: "hebcal" })];
      },
    });

    assert.deepEqual(fallbackRange, ["2026-12-17", "2027-12-31"]);
    assert.equal(result.usedFallback, true);
    assert.equal(result.lastGovDate, null);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].source, "hebcal");
  });
});
