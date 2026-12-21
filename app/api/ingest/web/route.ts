// app/api/ingest/web/route.ts
import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/auth/admin-next";
import { runWebIngest } from "@/lib/ingest/runWebIngest";

export async function POST(request: Request) {
  const denied = requireAdminApiAuth(request);
  if (denied) return denied;

  const result = await runWebIngest();
  return NextResponse.json({ ok: true, result });
}