// app/api/debug/db/route.ts
import { NextResponse } from "next/server";
import { requireDebugApiAuth } from "@/lib/auth/admin-next";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = requireDebugApiAuth(request);
  if (denied) return denied;

  const includeUrl = process.env.NODE_ENV !== "production";
  const safeUrl = (process.env.DATABASE_URL ?? "").replace(/:(.*?)@/, ":****@");
  return NextResponse.json({
    ok: true,
    ...(includeUrl ? { databaseUrl: safeUrl } : {}),
  });
}
