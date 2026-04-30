import Link from "next/link";

export default function Home() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-900 to-black p-6 text-white">
      <main className="mx-auto mt-16 max-w-5xl rounded-3xl border border-slate-700 bg-slate-900/60 p-10">
        <h1 className="text-4xl font-bold">Smart Home Automation Platform</h1>
        <p className="mt-4 max-w-2xl text-slate-300">
          Fullstack Next.js + MongoDB system with role-based access control,
          temporary guest access, authorized face management, and security logs.
        </p>
        <div className="mt-8 flex flex-wrap gap-4">
          <Link href="/auth/login" className="rounded-lg bg-white px-5 py-2 font-medium text-black">
            Login
          </Link>
          <Link href="/auth/signup" className="rounded-lg border border-slate-400 px-5 py-2 font-medium">
            Sign Up
          </Link>
          <Link href="/dashboard" className="rounded-lg border border-slate-400 px-5 py-2 font-medium">
            Open Dashboard
          </Link>
        </div>
      </main>
    </div>
  );
}
