"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function CameraClient() {
  const [mounted, setMounted] = useState(false);
  const [cameraState, setCameraState] = useState<"CONNECTING" | "READY" | "BLOCKED">("CONNECTING");
  const [cameraError, setCameraError] = useState("");
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [personName, setPersonName] = useState("No face");
  const [lastSeen, setLastSeen] = useState("");
  const [streamRefreshKey, setStreamRefreshKey] = useState(0);
  const [actuatorMsg, setActuatorMsg] = useState("");
  const [lastStatusAt, setLastStatusAt] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    let active = true;
    const loadStatus = async () => {
      try {
        const res = await fetch("/api/camera/status", { credentials: "include", cache: "no-store" });
        const payload = await res.json();
        if (!res.ok || !payload?.success) {
          if (res.status === 401) {
            window.location.href = "/auth?mode=login&next=/camera";
            return;
          }
          throw new Error(payload?.message || "Camera backend unavailable.");
        }
        if (!active) return;
        const s = payload.data?.status;
        setAuthorized(typeof s?.authorized === "boolean" ? s.authorized : null);
        setPersonName(typeof s?.name === "string" && s.name ? s.name : "No face");
        setLastSeen(typeof s?.timestamp === "string" ? s.timestamp : "");
        setCameraState("READY");
        setCameraError("");
        setLastStatusAt(Date.now());
      } catch (err) {
        if (!active) return;
        setCameraState("BLOCKED");
        setCameraError(err instanceof Error ? err.message : "Could not load backend camera status.");
      }
    };
    void loadStatus();
    const timer = window.setInterval(() => {
      void loadStatus();
    }, 2500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [mounted]);

  // Stream watchdog: force-refresh MJPEG if it stalls.
  useEffect(() => {
    if (!mounted) return;
    const watchdog = window.setInterval(() => {
      // If backend status updates are flowing, periodically rotate stream URL to prevent stale socket hangs.
      if (lastStatusAt > 0 && Date.now() - lastStatusAt < 8000) {
        setStreamRefreshKey((v) => v + 1);
      }
    }, 25000);
    return () => window.clearInterval(watchdog);
  }, [mounted, lastStatusAt]);

  function streamFailed() {
    setCameraState("BLOCKED");
    if (!cameraError) {
      setCameraError("Cannot display live stream. Reconnecting...");
    }
    window.setTimeout(() => {
      setStreamRefreshKey((v) => v + 1);
    }, 1200);
  }

  async function turnAlertsOff(target: "LED" | "BUZZER" | "BOTH") {
    setActuatorMsg("");
    try {
      const body =
        target === "LED"
          ? { led: "OFF" }
          : target === "BUZZER"
            ? { buzzer: "OFF" }
            : { led: "OFF", buzzer: "OFF" };
      const res = await fetch("/api/camera/actuators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.message || "Failed to send command.");
      }
      setActuatorMsg("Command sent.");
    } catch (err) {
      setActuatorMsg(err instanceof Error ? err.message : "Command failed.");
    }
  }

  const statusBox =
    authorized === true
      ? "border-emerald-400 bg-emerald-700/40"
      : authorized === false
        ? "border-rose-400 bg-rose-700/40"
        : "border-amber-400 bg-amber-700/40";

  if (!mounted) {
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-10 text-white">
        <div className="mx-auto max-w-5xl space-y-6">
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <h1 className="text-2xl font-semibold">USB Camera Stream (Backend)</h1>
            <p className="mt-2 text-sm text-slate-300">Loading camera dashboard...</p>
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
          <h1 className="text-2xl font-semibold">USB Camera Stream (Backend)</h1>
          <p className="mt-2 text-sm text-slate-300">
            This page shows backend-processed video and authorization status. No browser camera API
            is used.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-sm text-slate-300">Backend Status</p>
              <div
                className={`mt-2 h-20 w-20 rounded-md border ${
                  cameraState === "READY"
                    ? "border-emerald-400 bg-emerald-700/40"
                    : cameraState === "BLOCKED"
                      ? "border-rose-400 bg-rose-700/40"
                      : "border-amber-400 bg-amber-700/40"
                }`}
                title={cameraState}
              />
              <p className="mt-2 text-sm font-semibold">{cameraState}</p>
            </div>
            <div>
              <p className="text-sm text-slate-300">Current Status</p>
              <div className={`mt-2 h-20 w-20 rounded-md border ${statusBox}`} title={String(authorized)} />
              <p className="mt-2 text-sm font-semibold">
                {authorized === true ? "AUTHORIZED" : authorized === false ? "UNAUTHORIZED" : "UNKNOWN"}
              </p>
            </div>
            <div>
              <p className="text-sm text-slate-300">Detected Person</p>
              <p className="mt-3 text-lg font-semibold">{personName}</p>
              <p className="mt-2 text-xs text-slate-400" suppressHydrationWarning>
                Last update: {lastSeen || "n/a"}
              </p>
            </div>
          </div>
          {cameraError ? <p className="mt-3 text-xs text-rose-300">{cameraError}</p> : null}
        </section>

        <section className="rounded-2xl border border-slate-700 bg-black p-3">
          <img
            src={`/api/camera/stream?key=${streamRefreshKey}`}
            onError={streamFailed}
            alt="USB camera stream"
            className="h-[480px] w-full rounded object-contain"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => void turnAlertsOff("BUZZER")}
              className="rounded bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700"
            >
              Turn OFF Buzzer
            </button>
            <button
              onClick={() => void turnAlertsOff("LED")}
              className="rounded bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700"
            >
              Turn OFF LED
            </button>
            <button
              onClick={() => void turnAlertsOff("BOTH")}
              className="rounded bg-emerald-800 px-3 py-2 text-sm hover:bg-emerald-700"
            >
              Turn OFF Both
            </button>
            {actuatorMsg ? <p className="text-xs text-slate-300">{actuatorMsg}</p> : null}
          </div>
        </section>
      </div>
    </main>
  );
}
