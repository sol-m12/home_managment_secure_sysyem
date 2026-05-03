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

  if (loading) return <p className="rounded-lg border p-4">Loading faces...</p>;
  if (error) return <p className="rounded-lg border border-rose-300 p-4 text-rose-600">{error}</p>;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {faces.map((face) => (
        <article key={face._id} className="space-y-2 rounded-lg border p-3">
          <img src={face.imageUrl} alt={face.label} className="h-36 w-full rounded object-cover" />
          <h3 className="font-semibold">{face.label}</h3>
          <p className="text-sm">Status: {face.active ? "Active" : "Inactive"}</p>
          <p className="text-sm">Temporary: {face.isTemporary ? "Yes" : "No"}</p>
        </article>
      ))}
    </div>
  );
}
