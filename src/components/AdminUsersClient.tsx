"use client";

import { FormEvent, useEffect, useState } from "react";

type User = { _id: string; fullName: string; email: string; role: string; guestExpiryDate?: string };

export default function AdminUsersClient() {
  const [users, setUsers] = useState<User[]>([]);

  async function loadUsers() {
    const res = await fetch("/api/users");
    const json = await res.json();
    if (res.ok) setUsers(json.data.users);
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: fd.get("fullName"),
        email: fd.get("email"),
        password: fd.get("password"),
        role: fd.get("role"),
        guestExpiryDate: fd.get("guestExpiryDate") || null,
      }),
    });
    event.currentTarget.reset();
    loadUsers();
  }

  return (
    <div className="space-y-6">
      <form onSubmit={createUser} className="grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-2">
        <input name="fullName" required placeholder="Full Name" className="rounded-lg border px-3 py-2" />
        <input name="email" required type="email" placeholder="Email" className="rounded-lg border px-3 py-2" />
        <input name="password" required type="password" placeholder="Password" className="rounded-lg border px-3 py-2" />
        <select name="role" className="rounded-lg border px-3 py-2">
          <option value="family">Family Member</option>
          <option value="guest">Guest</option>
          <option value="admin">Admin</option>
        </select>
        <input name="guestExpiryDate" type="datetime-local" className="rounded-lg border px-3 py-2 md:col-span-2" />
        <button className="rounded-lg bg-black px-3 py-2 text-white md:col-span-2">Create User</button>
      </form>

      <div className="rounded-2xl border bg-white p-4">
        <h2 className="mb-3 text-lg font-semibold">All Users</h2>
        <div className="space-y-2">
          {users.map((user) => (
            <div key={user._id} className="rounded-lg border p-3">
              <p className="font-medium">{user.fullName}</p>
              <p className="text-sm text-slate-600">{user.email}</p>
              <p className="text-sm">Role: {user.role}</p>
              {user.guestExpiryDate && (
                <p className="text-sm text-amber-700">Guest expires: {new Date(user.guestExpiryDate).toLocaleString()}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
