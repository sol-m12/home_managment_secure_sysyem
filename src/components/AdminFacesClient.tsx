"use client";

import { FormEvent, useEffect, useState } from "react";

type Face = {
  _id: string;
  label: string;
  imageUrl: string;
  isTemporary: boolean;
  expiresAt?: string;
  active: boolean;
};

export default function AdminFacesClient() {
  const [faces, setFaces] = useState<Face[]>([]);

  async function loadFaces() {
    const res = await fetch("/api/faces");
    const json = await res.json();
    if (res.ok) setFaces(json.data.faces);
  }

  useEffect(() => {
    loadFaces();
  }, []);

  async function createFace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await fetch("/api/faces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: fd.get("userId"),
        label: fd.get("label"),
        imageUrl: fd.get("imageUrl"),
        isTemporary: fd.get("isTemporary") === "on",
        expiresAt: fd.get("expiresAt") || null,
      }),
    });
    event.currentTarget.reset();
    loadFaces();
  }

  async function removeFace(faceId: string) {
    await fetch(`/api/faces?faceId=${faceId}`, { method: "DELETE" });
    loadFaces();
  }

  return (
    <div className="space-y-6">
      <form onSubmit={createFace} className="grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-2">
        <input name="userId" required placeholder="User ID" className="rounded-lg border px-3 py-2" />
        <input name="label" required placeholder="Face Label" className="rounded-lg border px-3 py-2" />
        <input name="imageUrl" required placeholder="Face Image URL" className="rounded-lg border px-3 py-2 md:col-span-2" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isTemporary" />
          Temporary guest face authorization
        </label>
        <input name="expiresAt" type="datetime-local" className="rounded-lg border px-3 py-2" />
        <button className="rounded-lg bg-black px-3 py-2 text-white md:col-span-2">Add Face</button>
      </form>

      <div className="rounded-2xl border bg-white p-4">
        <h2 className="mb-3 text-lg font-semibold">Authorized Faces</h2>
        <div className="space-y-2">
          {faces.map((face) => (
            <div key={face._id} className="flex items-start justify-between rounded-lg border p-3">
              <div>
                <p className="font-medium">{face.label}</p>
                <p className="text-sm text-slate-600">{face.imageUrl}</p>
                <p className="text-sm">
                  {face.isTemporary ? "Temporary Access" : "Permanent Access"} - {face.active ? "Active" : "Expired"}
                </p>
                {face.expiresAt && <p className="text-xs text-amber-700">Expires: {new Date(face.expiresAt).toLocaleString()}</p>}
              </div>
              <button onClick={() => removeFace(face._id)} className="rounded-lg border px-2 py-1 text-sm">
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
