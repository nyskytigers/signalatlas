// app/api/ingest/youtube/route.ts
import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/auth/admin-next";
import { runYoutubeIngest } from "@/lib/ingest/runYoutubeIngest";

export async function POST(request: Request) {
  const denied = requireAdminApiAuth(request);
  if (denied) return denied;

  const result = await runYoutubeIngest();
  return NextResponse.json({ ok: true, result });
}