import Link from "next/link";

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 p-8">
        <h1 className="text-3xl font-bold">HomeAuto Control Center</h1>
        <p className="mt-3 text-slate-300">
          Login is required before controlling devices. Admin can assign who can
          control Light 1/2/3, Door, Window, and Fan.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/auth" className="rounded-lg bg-white px-4 py-2 text-black">
            Login / Sign Up
          </Link>
          <Link href="/dashboard" className="rounded-lg border px-4 py-2">
            Sensor Dashboard
          </Link>
          <Link href="/camera" className="rounded-lg border px-4 py-2">
            Camera Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
