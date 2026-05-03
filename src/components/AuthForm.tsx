"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type AuthFormProps = {
  mode: "login" | "signup";
  /** Where to go after successful login/signup (from middleware `next=`). */
  redirectNext?: string;
};

const FETCH_MS = 20000;

async function fetchJson(
  url: string,
  body: unknown,
  signal: AbortSignal
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
    signal,
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { ok: res.ok, status: res.status, json };
}

export default function AuthForm({ mode, redirectNext }: AuthFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [role, setRole] = useState<"FAMILY" | "GUEST">("FAMILY");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_MS);

    try {
      const formData = new FormData(event.currentTarget);
      const emailRaw = String(formData.get("email") ?? "").trim();
      const password = String(formData.get("password") ?? "");

      const nextPath =
        redirectNext && redirectNext.startsWith("/") ? redirectNext : "/dashboard";

      if (mode === "login") {
        const { ok, json } = await fetchJson(
          "/api/auth/login",
          { email: emailRaw, password },
          controller.signal
        );
        if (!ok) {
          setError(String(json.message ?? "Login failed."));
          return;
        }
        router.push(nextPath);
        router.refresh();
        return;
      }

      const fullName = String(formData.get("fullName") ?? "").trim();
      const guestExpiryDate =
        role === "GUEST"
          ? String(formData.get("guestExpiryDate") ?? "").trim() || null
          : null;

      const { ok, json } = await fetchJson(
        "/api/auth/signup",
        {
          fullName,
          email: emailRaw,
          password,
          role,
          guestExpiryDate,
        },
        controller.signal
      );

      if (!ok) {
        setError(String(json.message ?? "Sign up failed."));
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      setError(
        aborted
          ? "Request timed out. Start MongoDB and confirm MONGODB_URI in .env.local."
          : "Network error. Try again."
      );
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-lg"
    >
      {mode === "signup" && (
        <input
          name="fullName"
          placeholder="Full name"
          required
          autoComplete="name"
          className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500"
        />
      )}
      <input
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@gmail.com"
        required
        className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500"
      />
      <input
        name="password"
        type="password"
        placeholder="Password (min 8 characters)"
        required
        minLength={8}
        autoComplete={mode === "login" ? "current-password" : "new-password"}
        className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500"
      />
      {mode === "signup" && (
        <>
          <select
            name="role"
            value={role}
            onChange={(e) => setRole(e.target.value as "FAMILY" | "GUEST")}
            className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100"
          >
            <option value="FAMILY">Family member</option>
            <option value="GUEST">Guest (temporary)</option>
          </select>
          <p className="text-xs text-slate-400">
            The first account created becomes the owner (ADMIN) automatically. Later accounts need owner permission for controls.
          </p>
          {role === "GUEST" && (
            <input
              name="guestExpiryDate"
              type="datetime-local"
              required
              className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100"
            />
          )}
        </>
      )}
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      <button
        disabled={loading}
        type="submit"
        className="w-full rounded-lg bg-white px-3 py-2 font-medium text-slate-950 disabled:opacity-60"
      >
        {loading ? "Please wait…" : mode === "login" ? "Login" : "Create account"}
      </button>
    </form>
  );
}
