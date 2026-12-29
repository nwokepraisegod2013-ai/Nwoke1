import { NextResponse } from "next/server";
import { getLiveblocksClient } from "@/lib/liveblocks";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ enabled: Boolean(getLiveblocksClient()) }, {
    headers: { "Cache-Control": "no-store" },
  });
}
