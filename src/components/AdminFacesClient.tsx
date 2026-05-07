"use client";

import { useEffect, useState } from "react";

type FaceRecord = {
  _id: string;
  label: string;
  imageUrl: string;
  active: boolean;
  isTemporary: boolean;
  expiresAt?: string | null;
};

export default function AdminFacesClient() {
  const [faces, setFaces] = useState<FaceRecord[]>([]);
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [userId, setUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const loadFaces = async () => {
      try {
        setError("");
        const response = await fetch("/api/faces", { credentials: "include" });
        const payload = await response.json();
        if (!response.ok || !payload?.success) {
          throw new Error(payload?.message || "Failed to load faces.");
        }
        setFaces(payload.data.faces || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load faces.");
      } finally {
        setLoading(false);
      }
    };

    void loadFaces();
  }, []);

  useEffect(() => {
    const loadMe = async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        const payload = await res.json();
        if (res.ok && payload?.success) setUserId(payload.data.user?.id || "");
      } catch {
        /* noop */
      }
    };
    void loadMe();
  }, []);

  async function onAddFace(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim() || !file) {
      setMessage("Provide name and image.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const reader = new FileReader();
      const imageUrl: string = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read image."));
        reader.readAsDataURL(file);
      });
      const response = await fetch("/api/faces", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          label: label.trim(),
          imageUrl,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.message || "Failed to add authorized face.");
      }
      setFaces((prev) => [payload.data.face, ...prev]);
      setLabel("");
      setFile(null);
      setMessage("Authorized face added.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to add face.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="rounded-lg border p-4">Loading faces...</p>;
  if (error) return <p className="rounded-lg border border-rose-300 p-4 text-rose-600">{error}</p>;

  return (
    <div className="space-y-4">
      <form onSubmit={onAddFace} className="rounded-lg border p-3">
        <h3 className="mb-2 font-semibold">Add authorized person</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Person name"
            className="rounded border px-3 py-2 text-sm"
          />
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="rounded border px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-black px-3 py-2 text-sm text-white disabled:opacity-60"
          >
            {saving ? "Saving..." : "Add Face"}
          </button>
        </div>
        {message ? <p className="mt-2 text-sm">{message}</p> : null}
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {faces.map((face) => (
          <article key={face._id} className="space-y-2 rounded-lg border p-3">
            {face.imageUrl ? (
              <img src={face.imageUrl} alt={face.label} className="h-36 w-full rounded object-cover" />
            ) : (
              <div className="h-36 w-full rounded bg-slate-200" />
            )}
            <h3 className="font-semibold">{face.label}</h3>
            <p className="text-sm">Status: {face.active ? "Active" : "Inactive"}</p>
            <p className="text-sm">Temporary: {face.isTemporary ? "Yes" : "No"}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
