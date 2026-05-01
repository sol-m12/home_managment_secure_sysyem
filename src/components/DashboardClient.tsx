"use client";

import { useEffect, useMemo, useState } from "react";
import { io, Socket } from "socket.io-client";

type SensorState = {
  light: "ON" | "OFF";
  door: "OPEN" | "CLOSE";
  window: "OPEN" | "CLOSE";
};

type SensorType = keyof SensorState;

const INITIAL_STATE: SensorState = {
  light: "OFF",
  door: "CLOSE",
  window: "CLOSE",
};

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "";

function getCommandOptions(sensorType: SensorType) {
  if (sensorType === "light") return ["ON", "OFF"] as const;
  return ["OPEN", "CLOSE"] as const;
}

export default function DashboardClient() {
  const [state, setState] = useState<SensorState>(INITIAL_STATE);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");

  const socket = useMemo<Socket>(() => io(SOCKET_URL, { transports: ["websocket"] }), []);

  useEffect(() => {
    socket.on("connect", () => {
      setConnected(true);
      setError("");
    });

    socket.on("disconnect", () => {
      setConnected(false);
    });

    socket.on("sensor-state", (nextState: SensorState) => {
      setState(nextState);
    });

    socket.on("command-error", (message: string) => {
      setError(message);
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [socket]);

  function sendCommand<T extends SensorType>(sensorType: T, action: SensorState[T]) {
    setState((prev) => ({
      ...prev,
      [sensorType]: action,
    }));
    setError("");
    socket.emit("sensor-command", { sensorType, action });
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <h1 className="text-2xl font-semibold">Sensor Dashboard</h1>
          <p className="mt-2 text-sm text-slate-300">
            Flow: React Dashboard -&gt; Socket.IO -&gt; Backend -&gt; MQTT -&gt; ESP32
          </p>
          <p className="mt-3 text-sm">
            Connection:{" "}
            <span className={connected ? "text-emerald-400" : "text-amber-400"}>
              {connected ? "Live" : "Reconnecting..."}
            </span>
          </p>
          {error ? <p className="mt-2 text-sm text-rose-400">{error}</p> : null}
        </header>

        <div className="grid gap-4 md:grid-cols-3">
          {(["light", "door", "window"] as const).map((sensorType) => (
            <section
              key={sensorType}
              className="rounded-2xl border border-slate-700 bg-slate-900 p-5"
            >
              <h2 className="text-lg font-medium capitalize">{sensorType}</h2>
              <p className="mt-2 text-sm text-slate-300">Current state: {state[sensorType]}</p>
              <div className="mt-4 flex gap-2">
                {getCommandOptions(sensorType).map((action) => (
                  <button
                    key={action}
                    className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800"
                    onClick={() => sendCommand(sensorType, action)}
                    type="button"
                  >
                    {action}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
