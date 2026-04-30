import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-2 text-2xl font-bold">Login</h1>
      <p className="mb-6 text-sm text-slate-600">Access your home automation dashboard.</p>
      <AuthForm mode="login" />
      <p className="mt-4 text-sm text-slate-600">
        Need account? <Link href="/auth/signup" className="underline">Sign up</Link>
      </p>
    </main>
  );
}
