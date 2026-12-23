// app/api/debug/db-state/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/db/prisma";
import { requireDebugApiAuth } from "@/lib/auth/admin-next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const denied = requireDebugApiAuth(request);
  if (denied) return denied;

  const [labs, sources, items] = await Promise.all([
    prisma.lab.count(),
    prisma.source.count(),
    prisma.item.count(),
  ]);

  const includeUrl = process.env.NODE_ENV !== "production";
  const dbUrl = (process.env.DATABASE_URL ?? "").replace(/:(.*?)@/, ":****@");

  return NextResponse.json({
    route: "/api/debug/db-state",
    now: new Date().toISOString(),
    ...(includeUrl ? { databaseUrl: dbUrl } : {}),
    labs,
    sources,
    items,
  });
}
