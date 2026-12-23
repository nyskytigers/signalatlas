import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE_NAME,
  authorizeAdminHttpRequest,
  getAdminSessionCookieOptions,
  isDebugEndpointsEnabled,
  validateSameOriginRequest,
  verifyAdminSessionToken,
} from "./admin";

export function requireAdminApiAuth(request: Request): NextResponse | null {
  const result = authorizeAdminHttpRequest(request.headers, request.method);
  if (result.ok) {
    return null;
  }

  return NextResponse.json(
    {
      ok: false,
      error: result.reason,
      status: result.status,
    },
    { status: result.httpStatus }
  );
}

export function requireDebugApiAuth(request: Request): NextResponse | null {
  if (!isDebugEndpointsEnabled()) {
    return NextResponse.json(
      { ok: false, error: "Debug endpoints are disabled." },
      { status: 404 }
    );
  }

  return requireAdminApiAuth(request);
}

export async function isAdminSessionAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token).ok;
}

export async function requireAdminServerAction(): Promise<void> {
  const headerStore = await headers();
  const originCheck = validateSameOriginRequest(headerStore);
  if (!originCheck.ok) {
    throw new Error(`Unauthorized: ${originCheck.reason}`);
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const sessionResult = verifyAdminSessionToken(token);
  if (!sessionResult.ok) {
    throw new Error(
      sessionResult.status === "misconfigured"
        ? `Misconfigured: ${sessionResult.reason}`
        : `Unauthorized: ${sessionResult.reason}`
    );
  }
}

export async function setAdminSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  const opts = getAdminSessionCookieOptions();
  cookieStore.set(opts.name, token, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    secure: opts.secure,
    path: opts.path,
    maxAge: opts.maxAge,
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE_NAME);
}
