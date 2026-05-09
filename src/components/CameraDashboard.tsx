"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type CameraStatus = {
  authorized: boolean | null;
  name?: string;
  timestamp?: string;
  camera?: "ACTIVE" | "DISCONNECTED" | string;
  knownFaces?: number;
  detections?: Array<{
    authorized?: boolean;
    name?: string;
    box?: { top: number; left: number; right: number; bottom: number };
  }>;
};

type UiState = "CONNECTING" | "READY" | "BLOCKED";

function colorFor(state: UiState) {
  if (state === "READY") return "border-emerald-400 bg-emerald-700/40";
  if (state === "BLOCKED") return "border-rose-400 bg-rose-700/40";
  return "border-amber-400 bg-amber-700/40";
}

export default function CameraDashboard() {
  const [mounted, setMounted] = useState(false);
  const [uiState, setUiState] = useState<UiState>("CONNECTING");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<CameraStatus>({
    authorized: null,
    name: "No face",
    camera: "DISCONNECTED",
    knownFaces: 0,
  });
  const [lastOkAt, setLastOkAt] = useState(0);
  const [streamKey, setStreamKey] = useState(0);

  const authLabel = useMemo(() => {
    if (status.authorized === true) return "AUTHORIZED";
    if (status.authorized === false) return "UNAUTHORIZED";
    return "UNKNOWN";
  }, [status.authorized]);

  const authColor = useMemo(() => {
    if (status.authorized === true) return "text-emerald-400";
    if (status.authorized === false) return "text-rose-400";
    return "text-amber-300";
  }, [status.authorized]);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    let alive = true;

    const loadStatus = async () => {
      try {
        const res = await fetch("/api/camera/status", {
          credentials: "include",
          cache: "no-store",
        });
        const payload = await res.json().catch(() => null);

        if (!res.ok || !payload?.success) {
          if (res.status === 401) {
            window.location.href = "/auth?mode=login&next=/camera";
            return;
          }
          throw new Error(payload?.message || "Camera backend unavailable.");
        }

        const s: CameraStatus = payload.data?.status ?? {};
        if (!alive) return;
        setStatus({
          authorized: typeof s.authorized === "boolean" ? s.authorized : null,
          name: typeof s.name === "string" && s.name ? s.name : "No face",
          timestamp: typeof s.timestamp === "string" ? s.timestamp : "",
          camera: typeof s.camera === "string" ? s.camera : "DISCONNECTED",
          knownFaces: typeof s.knownFaces === "number" ? s.knownFaces : 0,
          detections: Array.isArray(s.detections) ? s.detections : [],
        });
        setUiState("READY");
        setError("");
        setLastOkAt(Date.now());
      } catch (e) {
        if (!alive) return;
        setUiState("BLOCKED");
        setError(e instanceof Error ? e.message : "Could not load camera status.");
      }
    };

    void loadStatus();
    const t = window.setInterval(loadStatus, 1200);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    const t = window.setInterval(() => {
      // If status is healthy, periodically rotate the stream URL
      // to avoid stale MJPEG sockets on some browsers.
      if (lastOkAt > 0 && Date.now() - lastOkAt < 7000) {
        setStreamKey((v) => v + 1);
      }
    }, 25000);
    return () => window.clearInterval(t);
  }, [mounted, lastOkAt]);

  function onStreamError() {
    setUiState("BLOCKED");
    setError((prev) => prev || "Cannot display live stream. Reconnecting…");
    window.setTimeout(() => setStreamKey((v) => v + 1), 1200);
  }

  if (!mounted) {
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-10 text-white">
        <div className="mx-auto max-w-5xl space-y-6">
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <h1 className="text-2xl font-semibold">Camera Dashboard</h1>
            <p className="mt-2 text-sm text-slate-300">Loading…</p>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700 bg-slate-900/80 px-4 py-3 text-sm">
          <span className="font-medium text-slate-200">Camera Dashboard</span>
          <nav className="flex flex-wrap gap-4 text-slate-300">
            <Link href="/dashboard" className="hover:text-white">
              Controls
            </Link>
            <Link href="/admin/users" className="hover:text-white">
              Admin
            </Link>
          </nav>
        </div>

        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">USB Camera + Face Recognition</h1>
              <p className="mt-2 text-sm text-slate-300">
                Live stream comes from backend (`ml/sol.py`) through `/api/camera/stream`.
              </p>
            </div>
            <div className="text-right text-xs text-slate-400">
              <p>Known faces: {status.knownFaces ?? 0}</p>
              <p className="mt-1" suppressHydrationWarning>
                Last update: {status.timestamp || "n/a"}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-sm text-slate-300">Backend</p>
              <div className={`mt-2 h-20 w-20 rounded-md border ${colorFor(uiState)}`} />
              <p className="mt-2 text-sm font-semibold">{uiState}</p>
            </div>
            <div>
              <p className="text-sm text-slate-300">Authorization</p>
              <div className="mt-2 h-20 w-20 rounded-md border border-slate-700 bg-slate-950" />
              <p className={`mt-2 text-sm font-bold ${authColor}`}>{authLabel}</p>
            </div>
            <div>
              <p className="text-sm text-slate-300">Detected Person</p>
              <p className="mt-3 text-lg font-semibold">{status.name || "No face"}</p>
              <p className="mt-2 text-xs text-slate-400">
                Camera: {status.camera === "ACTIVE" ? "Active" : "Disconnected"}
              </p>
            </div>
          </div>

          {error ? <p className="mt-3 text-xs text-rose-300">{error}</p> : null}
        </section>

        <section className="rounded-2xl border border-slate-700 bg-black p-3">
          <img
            src={`/api/camera/stream?key=${streamKey}`}
            onError={onStreamError}
            alt="USB camera stream"
            className="h-[520px] w-full rounded object-contain"
          />
        </section>
      </div>
    </main>
  );
}

