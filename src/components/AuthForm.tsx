"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type AuthFormProps = {
  mode: "login" | "signup";
};

export default function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [role, setRole] = useState("family");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const formData = new FormData(event.currentTarget);
    const payload = {
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      password: formData.get("password"),
      role,
      guestExpiryDate: formData.get("guestExpiryDate") || null,
    };

    const path = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
    const body = mode === "login" ? { email: payload.email, password: payload.password } : payload;
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    setLoading(false);

    if (!res.ok) {
      setError(json.message || "Request failed.");
      return;
    }

    if (mode === "signup") {
      router.push("/auth/login");
      return;
    }
    router.push("/dashboard");
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm">
      {mode === "signup" && (
        <input
          name="fullName"
          placeholder="Full name"
          required
          className="w-full rounded-lg border px-3 py-2"
        />
      )}
      <input name="email" type="email" placeholder="Email" required className="w-full rounded-lg border px-3 py-2" />
      <input
        name="password"
        type="password"
        placeholder="Password"
        required
        minLength={8}
        className="w-full rounded-lg border px-3 py-2"
      />
      {mode === "signup" && (
        <>
          <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className="w-full rounded-lg border px-3 py-2">
            <option value="admin">Admin (Owner)</option>
            <option value="family">Family Member</option>
            <option value="guest">Guest</option>
          </select>
          {role === "guest" && <input name="guestExpiryDate" type="datetime-local" required className="w-full rounded-lg border px-3 py-2" />}
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button disabled={loading} className="w-full rounded-lg bg-black px-3 py-2 text-white disabled:opacity-60">
        {loading ? "Please wait..." : mode === "login" ? "Login" : "Create account"}
      </button>
    </form>
  );
}
