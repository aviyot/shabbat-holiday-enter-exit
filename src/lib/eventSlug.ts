import type { ShabatRecord } from "./types";

function getIsoDate(dateStr: string): string {
  return dateStr.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? dateStr.slice(0, 10);
}

function toLegacyEventSlug(record: ShabatRecord): string {
  const year = getIsoDate(record.date).slice(0, 4);
  return `${record.type}-${record.parasha}-${year}`;
}

export function toEventSlug(record: ShabatRecord): string {
  return `${record.type}-${record.parasha}-${getIsoDate(record.date)}`;
}

export function findBySlug(records: readonly ShabatRecord[], slug: string): number {
  const exactIndex = records.findIndex((r) => toEventSlug(r) === slug);
  if (exactIndex >= 0) return exactIndex;
  return records.findIndex((r) => toLegacyEventSlug(r) === slug);
}
