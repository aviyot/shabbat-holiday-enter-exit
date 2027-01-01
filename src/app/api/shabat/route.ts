import { NextResponse } from "next/server";
import { fetchShabatData } from "@/lib/fetchShabatData";

export async function GET() {
  try {
    const records = await fetchShabatData();
    const hasFallback = records.some((record) => record.source === "hebcal");
    const staleWhileRevalidate = hasFallback ? 86400 : 604800;
    return NextResponse.json(records, {
      headers: {
        "Cache-Control": `public, max-age=3600, s-maxage=86400, stale-while-revalidate=${staleWhileRevalidate}`,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch data" },
      { status: 502 },
    );
  }
}
