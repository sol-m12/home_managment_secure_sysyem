import Link from "next/link";
import AuthForm from "@/components/AuthForm";

type SearchParams = { mode?: string; next?: string };

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const mode = params.mode === "signup" ? "signup" : "login";
  const next = typeof params.next === "string" ? params.next : "";

  const loginHref =
    "/auth?" +
    new URLSearchParams({
      mode: "login",
      ...(next ? { next } : {}),
    }).toString();

  const signupHref =
    "/auth?" +
    new URLSearchParams({
      mode: "signup",
      ...(next ? { next } : {}),
    }).toString();

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100">
      <div className="mx-auto mt-6 max-w-md">
        <h1 className="text-3xl font-bold">
          {mode === "login" ? "Login" : "Create account"}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Use your email (Gmail or any provider). After signing in you can open Sensor and Camera from the menu.
        </p>

        <div className="mt-6 flex gap-3">
          <Link
            href={loginHref}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              mode === "login"
                ? "bg-white text-slate-950"
                : "border border-slate-600 text-slate-200 hover:bg-slate-900"
            }`}
          >
            Login
          </Link>
          <Link
            href={signupHref}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              mode === "signup"
                ? "bg-white text-slate-950"
                : "border border-slate-600 text-slate-200 hover:bg-slate-900"
            }`}
          >
            Sign up
          </Link>
        </div>

        <div className="mt-8">
          <AuthForm mode={mode} redirectNext={next || undefined} />
        </div>
      </div>
    </main>
  );
}
