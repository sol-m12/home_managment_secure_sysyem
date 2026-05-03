"use client";

import { useEffect, useState } from "react";

const CONTROL_KEYS = ["LIGHT_1", "LIGHT_2", "LIGHT_3", "DOOR", "WINDOW", "FAN"];

type AppUser = {
  _id: string;
  fullName: string;
  email: string;
  role: "ADMIN" | "FAMILY" | "GUEST";
  isActive: boolean;
  guestExpiryDate?: string | null;
  allowedControls?: string[];
};

export default function AdminUsersClient() {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  useEffect(() => {
    const loadUsers = async () => {
      try {
        setError("");
        const response = await fetch("/api/users", { credentials: "include" });
        const payload = await response.json();
        if (!response.ok || !payload?.success) {
          throw new Error(payload?.message || "Failed to load users.");
        }
        setUsers(payload.data.users || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load users.");
      } finally {
        setLoading(false);
      }
    };

    void loadUsers();
  }, []);

  async function updateUser(user: AppUser) {
    try {
      setSavingUserId(user._id);
      setError("");
      const response = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: user._id,
          role: user.role,
          allowedControls:
            user.role === "ADMIN" ? [...CONTROL_KEYS] : user.allowedControls ?? [],
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.message || "Failed to update user.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user.");
    } finally {
      setSavingUserId(null);
    }
  }

  function setUserRole(userId: string, role: AppUser["role"]) {
    setUsers((prev) =>
      prev.map((user) =>
        user._id === userId
          ? {
              ...user,
              role,
              allowedControls:
                role === "ADMIN" ? [...CONTROL_KEYS] : user.allowedControls ?? [],
            }
          : user
      )
    );
  }

  function toggleControl(userId: string, controlKey: string) {
    setUsers((prev) =>
      prev.map((user) => {
        if (user._id !== userId || user.role === "ADMIN") return user;
        const current = user.allowedControls ?? [];
        const next = current.includes(controlKey)
          ? current.filter((key) => key !== controlKey)
          : [...current, controlKey];
        return { ...user, allowedControls: next };
      })
    );
  }

  if (loading) return <p className="rounded-lg border p-4">Loading users...</p>;
  if (error) return <p className="rounded-lg border border-rose-300 p-4 text-rose-600">{error}</p>;

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-100">
          <tr>
            <th className="px-3 py-2 text-left">Name</th>
            <th className="px-3 py-2 text-left">Email</th>
            <th className="px-3 py-2 text-left">Role / Permissions</th>
            <th className="px-3 py-2 text-left">Status</th>
            <th className="px-3 py-2 text-left">Action</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user._id} className="border-t">
              <td className="px-3 py-2">{user.fullName}</td>
              <td className="px-3 py-2">{user.email}</td>
              <td className="px-3 py-2">
                <select
                  value={user.role}
                  onChange={(event) =>
                    setUserRole(user._id, event.target.value as AppUser["role"])
                  }
                  className="rounded border px-2 py-1"
                >
                  <option value="ADMIN">ADMIN</option>
                  <option value="FAMILY">FAMILY</option>
                  <option value="GUEST">GUEST</option>
                </select>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CONTROL_KEYS.map((controlKey) => (
                    <label key={controlKey} className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={
                          user.role === "ADMIN" ||
                          (user.allowedControls ?? []).includes(controlKey)
                        }
                        disabled={user.role === "ADMIN"}
                        onChange={() => toggleControl(user._id, controlKey)}
                      />
                      {controlKey}
                    </label>
                  ))}
                </div>
              </td>
              <td className="px-3 py-2">{user.isActive ? "Active" : "Inactive"}</td>
              <td className="px-3 py-2">
                <button
                  className="rounded border px-3 py-1 text-xs"
                  onClick={() => updateUser(user)}
                  disabled={savingUserId === user._id}
                >
                  {savingUserId === user._id ? "Saving..." : "Save"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
