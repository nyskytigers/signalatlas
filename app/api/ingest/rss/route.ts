// app/api/ingest/rss/route.ts
import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/auth/admin-next";
import { runRssIngest } from "@/lib/ingest/runRssIngest";

export async function POST(request: Request) {
  const denied = requireAdminApiAuth(request);
  if (denied) return denied;

  const result = await runRssIngest();
  return NextResponse.json({ ok: true, ...result });
}