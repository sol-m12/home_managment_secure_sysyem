"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

const CAMERA_STREAM_URL =
  process.env.NEXT_PUBLIC_CAMERA_STREAM_URL || "http://localhost:8080/video";
function getSocketUrl() {
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

export default function CameraClient() {
  const socketRef = useRef<Socket | null>(null);
  const [authorization, setAuthorization] = useState("UNKNOWN");

  useEffect(() => {
    const socket = io(getSocketUrl(), {
      transports: ["websocket", "polling"],
      withCredentials: true,
    });
    socketRef.current = socket;
    socket.on("sensor-state", (state: { authorization?: string }) => {
      setAuthorization((state.authorization || "UNKNOWN").toUpperCase());
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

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
          <h1 className="text-2xl font-semibold">USB Camera Stream</h1>
          <p className="mt-2 text-sm text-slate-300">
            No ML processing is applied on this page. It only displays live image/video
            stream from your USB camera endpoint.
          </p>
          <p className="mt-1 text-xs text-slate-400">Stream URL: {CAMERA_STREAM_URL}</p>
          <div className="mt-4">
            <p className="text-sm text-slate-300">Authorization Status</p>
            <div
              className={`mt-2 h-20 w-20 rounded-md border ${
                authorization === "AUTHORIZED"
                  ? "border-emerald-400 bg-emerald-700/40"
                  : "border-rose-400 bg-rose-700/40"
              }`}
              title={authorization}
            />
            <p className="mt-2 text-sm font-semibold">{authorization}</p>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-700 bg-black p-3">
          <img
            src={CAMERA_STREAM_URL}
            alt="USB camera stream"
            className="h-[480px] w-full rounded object-contain"
          />
        </section>
      </div>
    </main>
  );
}
