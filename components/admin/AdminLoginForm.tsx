"use client";

import { useActionState } from "react";
import { loginAdminAction, type AdminLoginState } from "@/app/admin/actions";

const initialState: AdminLoginState = { error: null };

export function AdminLoginForm({ configured }: { configured: boolean }) {
  const [state, formAction, isPending] = useActionState(
    loginAdminAction,
    initialState
  );

  if (!configured) {
    return (
      <section className="utility-section">
        <p className="text-red-500">
          Admin authentication is not configured on this server.
        </p>
      </section>
    );
  }

  return (
    <section className="utility-section">
      <h2>Administrator Sign In</h2>

      <form action={formAction} className="mt-4 flex flex-col gap-3 max-w-sm">
        <label htmlFor="admin-secret" className="text-sm font-medium">
          Admin Login Secret
        </label>
        <input
          id="admin-secret"
          name="secret"
          type="password"
          required
          autoComplete="current-password"
          className="border rounded px-3 py-2 bg-transparent"
        />
        {state.error ? (
          <p className="text-sm text-red-500">{state.error}</p>
        ) : null}
        <button type="submit" disabled={isPending}>
          {isPending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </section>
  );
}
