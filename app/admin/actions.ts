// app/admin/actions.ts
"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import {
  createAdminSessionToken,
  validateSameOriginRequest,
  verifyAdminLoginSecret,
} from "@/lib/auth/admin";
import {
  clearAdminSessionCookie,
  requireAdminServerAction,
  setAdminSessionCookie,
} from "@/lib/auth/admin-next";
import { runRssIngest } from "@/lib/ingest/runRssIngest";
import { runArxivIngest } from "@/lib/ingest/runArxivIngest";
import { runGithubIngest } from "@/lib/ingest/runGithubIngest";
import { runYoutubeIngest } from "@/lib/ingest/runYoutubeIngest";
import { runWebIngest } from "@/lib/ingest/runWebIngest";

export type AdminLoginState = {
  error: string | null;
};

export async function loginAdminAction(
  _prevState: AdminLoginState,
  formData: FormData
): Promise<AdminLoginState> {
  const originCheck = validateSameOriginRequest(await headers());
  if (!originCheck.ok) {
    return { error: "Invalid request origin." };
  }

  const secret = formData.get("secret");
  const verification = verifyAdminLoginSecret(
    typeof secret === "string" ? secret : ""
  );
  if (!verification.ok) {
    return { error: verification.reason };
  }

  const token = createAdminSessionToken();
  if (!token) {
    return { error: "Admin session signing is not configured." };
  }

  await setAdminSessionCookie(token);
  revalidatePath("/admin");
  return { error: null };
}

export async function logoutAdminAction(): Promise<void> {
  const originCheck = validateSameOriginRequest(await headers());
  if (!originCheck.ok) {
    throw new Error("Unauthorized: Invalid request origin.");
  }

  await clearAdminSessionCookie();
  revalidatePath("/admin");
}

export async function runIngestAction(kind: string) {
  await requireAdminServerAction();

  if (kind === "rss") await runRssIngest();
  else if (kind === "arxiv") await runArxivIngest();
  else if (kind === "github") await runGithubIngest();
  else if (kind === "youtube") await runYoutubeIngest();
  else if (kind === "web") await runWebIngest();
  else if (kind === "all") {
    await runRssIngest();
    await runArxivIngest();
    await runGithubIngest();
    await runYoutubeIngest();
    await runWebIngest();
  } else {
    throw new Error(`Unknown ingest kind: ${kind}`);
  }

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/trending");
}
