// app/api/admin/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/db/prisma";
import { requireAdminApiAuth } from "@/lib/auth/admin-next";

export async function GET(request: Request) {
  const denied = requireAdminApiAuth(request);
  if (denied) return denied;

  try {
    const [labs, sources, items, latestRun] = await Promise.all([
      prisma.lab.count(),
      prisma.source.count(),
      prisma.item.count(),
      prisma.ingestRun.findFirst({
        orderBy: { startedAt: "desc" },
        select: {
          id: true,
          type: true,
          status: true,
          startedAt: true,
          finishedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      counts: {
        labs,
        sources,
        items,
      },
      latestRun,
      now: new Date().toISOString(),
    });
    } catch (err: unknown) {
      const message =
        process.env.NODE_ENV === "production"
          ? "Internal server error."
          : err instanceof Error
            ? err.message
            : String(err);

      return Response.json(
        {
          ok: false,
          error: message,
        },
        { status: 500 }
      );
    }
}