import { NextResponse } from "next/server";
import { fetchShabatData } from "@/lib/fetchShabatData";

export async function GET() {
  try {
    const records = await fetchShabatData();
    return NextResponse.json(records, {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch data" },
      { status: 502 },
    );
  }
}
