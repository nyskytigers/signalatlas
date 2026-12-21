// app/api/debug/items/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/db/prisma";
import { requireDebugApiAuth } from "@/lib/auth/admin-next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const denied = requireDebugApiAuth(request);
  if (denied) return denied;

  const count = await prisma.item.count();

  const items = await prisma.item.findMany({
    take: 10,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      url: true,
      createdAt: true,
      sourceId: true,
      externalId: true,
    },
  });

  const includeUrl = process.env.NODE_ENV !== "production";
  const dbUrl = (process.env.DATABASE_URL ?? "").replace(/:(.*?)@/, ":****@");

  return NextResponse.json({
    route: "/api/debug/items",
    now: new Date().toISOString(),
    ...(includeUrl ? { databaseUrl: dbUrl } : {}),
    count,
    items,
  });
}
