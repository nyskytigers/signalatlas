// app/api/ingest/github/route.ts
import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/auth/admin-next";
import { runGithubIngest } from "@/lib/ingest/runGithubIngest";

export async function POST(request: Request) {
  const denied = requireAdminApiAuth(request);
  if (denied) return denied;

  const result = await runGithubIngest();
  return NextResponse.json({ ok: true, result });
}