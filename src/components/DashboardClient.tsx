"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Me = { userId: string; fullName: string; email: string; role: string };
type Device = { _id: string; name: string; type: string; isOn: boolean };

export default function DashboardClient() {
  const [me, setMe] = useState<Me | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [alerts, setAlerts] = useState<Array<{ _id: string; title: string; severity: string }>>([]);

  async function fetchAll() {
    const meRes = await fetch("/api/auth/me");
    const meJson = await meRes.json();
    if (meRes.ok) setMe(meJson.data.user);

    const deviceRes = await fetch("/api/devices");
    const deviceJson = await deviceRes.json();
    if (deviceRes.ok) setDevices(deviceJson.data.devices);

    const alertsRes = await fetch("/api/alerts");
    if (alertsRes.ok) {
      const alertsJson = await alertsRes.json();
      setAlerts(alertsJson.data.alerts);
    }
  }

  useEffect(() => {
    fetchAll();
  }, []);

  async function toggleDevice(device: Device) {
    await fetch("/api/devices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: device._id, isOn: !device.isOn }),
    });
    fetchAll();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/auth/login";
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-center justify-between rounded-2xl border bg-white p-4">
          <div>
            <h1 className="text-xl font-semibold">Home Automation Dashboard</h1>
            <p className="text-sm text-slate-600">
              {me?.fullName} ({me?.role})
            </p>
          </div>
          <div className="flex gap-3">
            {me?.role === "admin" && <Link className="rounded-lg border px-3 py-2 text-sm" href="/admin/users">Manage Users</Link>}
            {me?.role === "admin" && <Link className="rounded-lg border px-3 py-2 text-sm" href="/admin/faces">Manage Faces</Link>}
            <button onClick={logout} className="rounded-lg bg-black px-3 py-2 text-sm text-white">
              Logout
            </button>
          </div>
        </header>

        <section className="rounded-2xl border bg-white p-4">
          <h2 className="mb-3 text-lg font-semibold">Devices</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {devices.map((device) => (
              <div key={device._id} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="font-medium">{device.name}</p>
                  <p className="text-sm text-slate-600">{device.type}</p>
                </div>
                {me?.role === "guest" ? (
                  <span className="text-sm">{device.isOn ? "ON" : "OFF"}</span>
                ) : (
                  <button onClick={() => toggleDevice(device)} className="rounded-lg border px-3 py-1 text-sm">
                    {device.isOn ? "Turn Off" : "Turn On"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {me?.role !== "guest" && (
          <section className="rounded-2xl border bg-white p-4">
            <h2 className="mb-3 text-lg font-semibold">Security Alerts</h2>
            <div className="space-y-2">
              {alerts.map((alert) => (
                <div key={alert._id} className="rounded-lg border p-2">
                  <p className="font-medium">{alert.title}</p>
                  <p className="text-sm text-slate-600">Severity: {alert.severity}</p>
                </div>
              ))}
              {alerts.length === 0 && <p className="text-sm text-slate-500">No alerts.</p>}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
