import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export default function SignupPage() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-2 text-2xl font-bold">Create Account</h1>
      <p className="mb-6 text-sm text-slate-600">Register as Admin, Family Member, or Guest.</p>
      <AuthForm mode="signup" />
      <p className="mt-4 text-sm text-slate-600">
        Have account? <Link href="/auth/login" className="underline">Login</Link>
      </p>
    </main>
  );
}
