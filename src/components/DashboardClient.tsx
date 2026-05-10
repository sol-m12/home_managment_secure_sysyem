"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import {
  parseNaturalLanguage,
  type DeviceCommandKey,
} from "@/lib/naturalCommands";

/** Minimal Web Speech API surface (DOM lib omits this in some TS configs). */
type VoiceRecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: VoiceRecognitionResultEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onend: (() => void) | null;
};

type VoiceRecognitionResultEvent = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
};

type SensorState = {
  light1: "ON" | "OFF";
  light2: "ON" | "OFF";
  light3: "ON" | "OFF";
  door: "OPEN" | "CLOSE";
  window: "OPEN" | "CLOSE";
  fan: "ON" | "OFF";
  led: "ON" | "OFF";
  buzzer: "ON" | "OFF";
  doorAccess: string;
  doorServo: string;
  doorRelay: string;
  /** Latest payload text from ESP (empty until first MQTT message). */
  pir1: string;
  pir2: string;
  servo: string;
  smoke: string;
  camera: "ACTIVE" | "DISCONNECTED";
  authorization: string;
  customTopics?: Record<string, string>;
  mqttConnected?: boolean;
  mqttConfigured?: boolean;
};

type CommandKey = DeviceCommandKey | "BUZZER";
type CommandStateKey =
  | "light1"
  | "light2"
  | "light3"
  | "door"
  | "window"
  | "fan"
  | "buzzer";
type CustomMode = "SUBSCRIBE" | "PUBLISH" | "BOTH";
type CustomDevice = {
  _id: string;
  name: string;
  type: string;
  topic: string;
  mode: CustomMode;
  defaultPayload?: string;
};

const INITIAL_STATE: SensorState = {
  light1: "OFF",
  light2: "OFF",
  light3: "OFF",
  door: "CLOSE",
  window: "CLOSE",
  fan: "OFF",
  led: "OFF",
  buzzer: "OFF",
  doorAccess: "",
  doorServo: "",
  doorRelay: "",
  pir1: "",
  pir2: "",
  servo: "",
  smoke: "",
  camera: "DISCONNECTED",
  authorization: "UNKNOWN",
  customTopics: {},
  mqttConnected: false,
  mqttConfigured: false,
};

const COMMAND_LABELS: Record<CommandKey, string> = {
  LIGHT_1: "Light 1",
  LIGHT_2: "Light 2",
  LIGHT_3: "Light 3",
  LIGHT_ALL: "All Lights",
  DOOR: "Door",
  WINDOW: "Window",
  FAN: "Fan",
  BUZZER: "Buzzer",
};

const COMMAND_TOPICS: Record<CommandKey, string> = {
  LIGHT_1: "sensor/light/1",
  LIGHT_2: "sensor/light/2",
  LIGHT_3: "sensor/light/3",
  LIGHT_ALL: "sensor/light/all",
  DOOR: "sensor/door/command",
  WINDOW: "sensor/window",
  FAN: "sensor/fan",
  BUZZER: "sensor/buzzer",
};

const COMMAND_STATE_KEY: Partial<Record<CommandKey, CommandStateKey>> = {
  LIGHT_1: "light1",
  LIGHT_2: "light2",
  LIGHT_3: "light3",
  DOOR: "door",
  WINDOW: "window",
  FAN: "fan",
  BUZZER: "buzzer",
};

function getSocketUrl() {
  if (typeof window === "undefined") return "";
  // Always prefer same origin so auth cookie is sent reliably.
  return window.location.origin;
}

function getSpeechRecognitionCtor(): (new () => VoiceRecognitionInstance) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window &
    typeof globalThis & {
      SpeechRecognition?: new () => VoiceRecognitionInstance;
      webkitSpeechRecognition?: new () => VoiceRecognitionInstance;
    };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getCommandOptions(commandKey: CommandKey) {
  if (["DOOR", "WINDOW"].includes(commandKey)) {
    return ["OPEN", "CLOSE"] as const;
  }
  return ["ON", "OFF"] as const;
}

function getStatusColor(status: string) {
  if (
    status === "ON" ||
    status === "OPEN" ||
    status === "ACTIVE" ||
    status === "MOTION" ||
    status === "ROTATING" ||
    status === "SMOKE_DETECTED"
  ) {
    return "text-emerald-400";
  }
  return "text-rose-400";
}

const ESP_SENSOR_PLACEHOLDER = "Waiting for ESP…";

function displayEspMqttValue(value: string) {
  const t = String(value ?? "").trim();
  return t || ESP_SENSOR_PLACEHOLDER;
}

/** Color hints for common payloads; unknown text from device uses sky. */
function getEspSensorColor(value: string) {
  if (!String(value ?? "").trim()) return "text-slate-500";
  const u = String(value).toUpperCase().replace(/\s+/g, "_");
  if (u === "SMOKE_DETECTED" || (u.includes("SMOKE") && !u.includes("NO"))) {
    return "text-rose-400";
  }
  if (u === "MOTION") return "text-emerald-400";
  if (u === "NO_MOTION") return "text-slate-400";
  if (u === "ROTATING") return "text-emerald-400";
  if (u === "IDLE") return "text-slate-400";
  if (u === "NO_SMOKE") return "text-slate-400";
  return "text-sky-300";
}

export default function DashboardClient() {
  const [state, setState] = useState<SensorState>(INITIAL_STATE);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [loadingUser, setLoadingUser] = useState(true);
  const [currentUser, setCurrentUser] = useState<{
    fullName: string;
    role: string;
    allowedControls?: string[];
  } | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const recognitionRef = useRef<VoiceRecognitionInstance | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState<boolean | null>(null);
  const [lastVoiceDisplay, setLastVoiceDisplay] = useState("");
  const [lastVoiceCommand, setLastVoiceCommand] = useState("");
  const [lastTextCommand, setLastTextCommand] = useState("");
  const [textCmd, setTextCmd] = useState("");
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [nlError, setNlError] = useState("");
  const [customDevices, setCustomDevices] = useState<CustomDevice[]>([]);
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customForm, setCustomForm] = useState({
    name: "",
    type: "CUSTOM",
    topic: "",
    mode: "SUBSCRIBE" as CustomMode,
    defaultPayload: "",
  });
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    topic: "",
    mode: "SUBSCRIBE" as CustomMode,
    defaultPayload: "",
    type: "CUSTOM",
  });
  const [publishDraft, setPublishDraft] = useState<Record<string, string>>({});
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);
  const [saveEditBusy, setSaveEditBusy] = useState(false);
  const [buzzerOffPending, setBuzzerOffPending] = useState(false);
  const [doorPasscode, setDoorPasscode] = useState("");
  const [doorAttempts, setDoorAttempts] = useState(0);

  const deniedDoorAccess = /DENY|DENIED|INCORRECT|INVALID|REJECT/i;
  const grantedDoorAccess = /ALLOW|GRANT|SUCCESS|UNLOCK|OPENED/i;

  useEffect(() => {
    setVoiceSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

  useEffect(() => {
    if (state.buzzer === "OFF") setBuzzerOffPending(false);
  }, [state.buzzer]);

  useEffect(() => {
    const status = String(state.doorAccess || "").trim();
    if (!status) return;
    if (deniedDoorAccess.test(status)) {
      setDoorAttempts((prev) => Math.min(prev + 1, 3));
      return;
    }
    if (grantedDoorAccess.test(status)) {
      setDoorAttempts(0);
    }
  }, [state.doorAccess]);

  useEffect(() => {
    if (!lastVoiceDisplay) return;
    const timer = window.setTimeout(() => setLastVoiceDisplay(""), 8000);
    return () => window.clearTimeout(timer);
  }, [lastVoiceDisplay]);

  useEffect(() => {
    const loadMe = async () => {
      try {
        const response = await fetch("/api/auth/me", { credentials: "include" });
        const payload = await response.json();
        if (!response.ok || !payload.success) {
          setCurrentUser(null);
          setError("Please login first.");
          return;
        }
        setCurrentUser(payload.data.user);
      } catch {
        setCurrentUser(null);
        setError("Unable to verify login.");
      } finally {
        setLoadingUser(false);
      }
    };
    void loadMe();
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const url = getSocketUrl();
    const socket = io(url, {
      transports: ["websocket", "polling"],
      path: "/socket.io/",
      withCredentials: true,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      setError("");
    });

    socket.on("connect_error", (err) => {
      setConnected(false);
      setError(err.message || "Socket connection failed. Use npm run dev (custom server).");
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
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        /* noop */
      }
      recognitionRef.current = null;
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const loadCustomDevices = async () => {
      try {
        const response = await fetch("/api/devices", { credentials: "include" });
        const payload = await response.json();
        if (!response.ok || !payload.success) return;
        const devices = (payload.data?.devices || []) as CustomDevice[];
        const filtered = devices.filter((d) => String(d.topic || "").trim());
        setCustomDevices(filtered);
      } catch {
        /* noop */
      }
    };
    void loadCustomDevices();
  }, [currentUser]);

  useEffect(() => {
    setPublishDraft((prev) => {
      const next = { ...prev };
      for (const d of customDevices) {
        if (next[d._id] === undefined) {
          next[d._id] = d.defaultPayload ?? "";
        }
      }
      for (const key of Object.keys(next)) {
        if (!customDevices.some((d) => d._id === key)) delete next[key];
      }
      return next;
    });
  }, [customDevices]);

  useEffect(() => {
    if (!connected || !customDevices.length) return;
    const socket = socketRef.current;
    if (!socket?.connected) return;
    for (const device of customDevices) {
      if (device.mode === "SUBSCRIBE" || device.mode === "BOTH") {
        socket.emit("custom-device-register", {
          topic: device.topic,
          mode: device.mode,
        });
      }
    }
  }, [connected, customDevices]);

  const allowedControls = Array.isArray(currentUser?.allowedControls)
    ? currentUser.allowedControls
    : [];

  function canControl(commandKey: CommandKey): boolean {
    if (!currentUser) return false;
    if (currentUser.role === "ADMIN") return true;
    if (commandKey === "LIGHT_ALL") {
      return (
        canControl("LIGHT_1") && canControl("LIGHT_2") && canControl("LIGHT_3")
      );
    }
    return allowedControls.includes(commandKey);
  }

  function sendCommand(commandKey: CommandKey, action: string) {
    if (!canControl(commandKey)) {
      setError("You do not have permission for this control.");
      return;
    }
    setError("");
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError("Not connected to server. Run npm run dev (not next dev alone).");
      return;
    }
    socket.emit("sensor-command", { commandKey, action });
  }

  function sendDoorSecuredAction(action: "OPEN" | "CLOSE") {
    if (!canControl("DOOR")) {
      setError("You do not have permission for this control.");
      return;
    }
    if (doorAttempts >= 3) {
      setError("Door locked after 3 incorrect passcode attempts.");
      return;
    }
    const passcode = doorPasscode.trim();
    if (!passcode) {
      setError("Enter passcode first.");
      return;
    }
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError("Not connected to server. Run npm run dev (not next dev alone).");
      return;
    }
    setError("");
    socket.emit("door-secured-action", { action, passcode });
  }

  function publishCustomDevice(device: CustomDevice, payload?: string) {
    if (!currentUser || currentUser.role !== "ADMIN") {
      setError("Only admin can publish custom topics.");
      return;
    }
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError("Not connected to server. Run npm run dev (not next dev alone).");
      return;
    }
    const body = String(payload ?? device.defaultPayload ?? "").trim();
    socket.emit("custom-topic-publish", {
      topic: device.topic,
      payload: body || "ON",
    });
  }

  async function saveCustomDevice() {
    if (!currentUser || currentUser.role !== "ADMIN") {
      setError("Only admin can add custom devices.");
      return;
    }
    if (!customForm.name.trim() || !customForm.topic.trim()) {
      setError("Custom name and topic are required.");
      return;
    }
    setSavingCustom(true);
    setError("");
    try {
      const response = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: customForm.name.trim(),
          type: customForm.type,
          topic: customForm.topic.trim(),
          mode: customForm.mode,
          defaultPayload: customForm.defaultPayload.trim(),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setError(payload?.error?.message || "Failed to add custom device.");
        return;
      }
      const created = payload.data.device as CustomDevice;
      setCustomDevices((prev) => [...prev, created]);
      if (created.mode === "SUBSCRIBE" || created.mode === "BOTH") {
        socketRef.current?.emit("custom-device-register", {
          topic: created.topic,
          mode: created.mode,
        });
      }
      setShowAddCustom(false);
      setCustomForm({
        name: "",
        type: "CUSTOM",
        topic: "",
        mode: "SUBSCRIBE",
        defaultPayload: "",
      });
    } catch {
      setError("Unable to save custom device.");
    } finally {
      setSavingCustom(false);
    }
  }

  function startEditDevice(device: CustomDevice) {
    if (currentUser?.role !== "ADMIN") return;
    setShowAddCustom(false);
    setEditingDeviceId(device._id);
    setEditForm({
      name: device.name,
      topic: device.topic,
      mode: device.mode,
      defaultPayload: device.defaultPayload ?? "",
      type: device.type || "CUSTOM",
    });
  }

  async function saveEditedDevice(deviceId: string) {
    if (currentUser?.role !== "ADMIN") return;
    if (!editForm.name.trim() || !editForm.topic.trim()) {
      setError("Edit: name and topic are required.");
      return;
    }
    setSaveEditBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/devices/${deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: editForm.name.trim(),
          topic: editForm.topic.trim(),
          mode: editForm.mode,
          defaultPayload: editForm.defaultPayload.trim(),
          type: editForm.type,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setError(payload?.error?.message || "Failed to update device.");
        return;
      }
      const updated = payload.data.device as CustomDevice;
      setCustomDevices((prev) => prev.map((d) => (d._id === deviceId ? updated : d)));
      setEditingDeviceId(null);
    } catch {
      setError("Unable to update device.");
    } finally {
      setSaveEditBusy(false);
    }
  }

  async function deleteCustomDevice(device: CustomDevice) {
    if (currentUser?.role !== "ADMIN") return;
    if (!window.confirm(`Remove custom device "${device.name}"?`)) return;
    setDeleteBusyId(device._id);
    setError("");
    try {
      const response = await fetch(`/api/devices/${device._id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setError(payload?.error?.message || "Failed to delete device.");
        return;
      }
      setCustomDevices((prev) => prev.filter((d) => d._id !== device._id));
      if (editingDeviceId === device._id) setEditingDeviceId(null);
    } catch {
      setError("Unable to delete device.");
    } finally {
      setDeleteBusyId(null);
    }
  }

  function publishFromDraft(device: CustomDevice) {
    const draft = (publishDraft[device._id] ?? "").trim();
    publishCustomDevice(device, draft || undefined);
  }

  function pushHistory(entry: string) {
    const trimmed = entry.trim();
    if (!trimmed) return;
    setCommandHistory((prev) =>
      [trimmed, ...prev.filter((item) => item !== trimmed)].slice(0, 5)
    );
  }

  function clearSilenceTimer() {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }

  function armSilenceStop(recognition: VoiceRecognitionInstance) {
    clearSilenceTimer();
    silenceTimerRef.current = setTimeout(() => {
      try {
        recognition.stop();
      } catch {
        /* noop */
      }
    }, 5000);
  }

  function stopListening() {
    clearSilenceTimer();
    const active = recognitionRef.current;
    if (active) {
      try {
        active.stop();
      } catch {
        /* noop */
      }
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function startListening() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setNlError("Voice input is not supported in this browser.");
      return;
    }
    stopListening();

    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: VoiceRecognitionResultEvent) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? "";
        if (result.isFinal) finalChunk += piece;
        else interim += piece;
      }
      const phrase = (finalChunk || interim).trim();
      if (phrase) {
        setLastVoiceDisplay(phrase);
        armSilenceStop(recognition);
      }
      if (finalChunk.trim()) {
        executeNaturalLanguage(finalChunk.trim(), "voice");
        armSilenceStop(recognition);
      }
    };

    recognition.onerror = () => {
      clearSilenceTimer();
      setListening(false);
    };

    recognition.onend = () => {
      clearSilenceTimer();
      recognitionRef.current = null;
      setListening(false);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      setNlError("");
      armSilenceStop(recognition);
    } catch {
      setNlError("Could not start the microphone.");
      setListening(false);
    }
  }

  function toggleListening() {
    if (listening) {
      stopListening();
      return;
    }
    startListening();
  }

  function executeNaturalLanguage(raw: string, source: "voice" | "text") {
    const parsed = parseNaturalLanguage(raw);
    if (!parsed.ok) {
      setNlError(parsed.error);
      return;
    }

    setNlError("");
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError("Not connected to server. Run npm run dev (not next dev alone).");
      return;
    }

    setError("");
    const denied: CommandKey[] = [];
    for (const cmd of parsed.commands) {
      if (!canControl(cmd.commandKey)) {
        denied.push(cmd.commandKey);
        continue;
      }
      socket.emit("sensor-command", {
        commandKey: cmd.commandKey,
        action: cmd.action,
      });
    }

    pushHistory(raw);
    if (source === "voice") {
      setLastVoiceCommand(raw);
    } else {
      setLastTextCommand(raw);
    }

    if (denied.length) {
      const labels = denied.map((key) => COMMAND_LABELS[key]).join(", ");
      setError(`No permission for: ${labels}`);
    }
  }

  function submitTextCommand() {
    const trimmed = textCmd.trim();
    if (!trimmed) return;
    executeNaturalLanguage(trimmed, "text");
    setTextCmd("");
  }

  function masterAllOff() {
    executeNaturalLanguage("turn off everything", "text");
  }

  function masterAllOn() {
    executeNaturalLanguage("all on", "text");
  }

  const mqttConfigured = state.mqttConfigured ?? false;
  const mqttConnected = state.mqttConnected ?? false;

  if (loadingUser) {
    return <main className="p-6 text-white">Checking login...</main>;
  }

  if (!currentUser) {
    return (
      <main className="mx-auto mt-12 max-w-lg rounded-xl border border-rose-500 bg-slate-900 p-6 text-white">
        <h1 className="text-xl font-semibold">Login Required</h1>
        <p className="mt-2 text-sm text-slate-300">
          Please login/signup first. Device control is restricted to authenticated
          users and admin permissions.
        </p>
        <div className="mt-4 flex gap-3">
          <Link href="/auth?mode=login" className="rounded-lg bg-white px-4 py-2 text-black">
            Login
          </Link>
          <Link href="/auth?mode=signup" className="rounded-lg border px-4 py-2">
            Sign Up
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700 bg-slate-900/80 px-4 py-3 text-sm">
          <span className="font-medium text-slate-200">HomeAuto</span>
          <nav className="flex flex-wrap gap-4 text-slate-300">
            <Link href="/" className="hover:text-white">
              Home
            </Link>
            <Link href="/dashboard" className="hover:text-white">
              Controls
            </Link>
            <Link href="/camera" className="hover:text-white">
              Camera
            </Link>
            <Link href="/admin/users" className="hover:text-white">
              Admin Users
            </Link>
            <Link href="/admin/faces" className="hover:text-white">
              Admin Faces
            </Link>
          </nav>
        </div>

        <header className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-2xl font-semibold">Sensor Control Dashboard</h1>
            {currentUser.role === "ADMIN" ? (
              <button
                type="button"
                className="rounded-lg border border-emerald-400 px-3 py-1 text-lg font-semibold text-emerald-200 hover:bg-emerald-500/10"
                onClick={() => setShowAddCustom((v) => !v)}
                title="Add custom device/sensor"
              >
                +
              </button>
            ) : null}
          </div>
          <p className="mt-2 text-sm text-slate-300">
            Welcome, {currentUser.fullName} ({currentUser.role})
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Flow: React Dashboard → Socket.IO → Backend → MQTT → ESP32
          </p>
          <div className="mt-4 grid gap-2 text-sm text-slate-300 sm:grid-cols-2">
            <p>
              Socket.IO:{" "}
              <span className={connected ? "text-emerald-400" : "text-amber-400"}>
                {connected ? "Connected" : "Reconnecting…"}
              </span>
            </p>
            <p>
              MQTT:{" "}
              <span
                className={
                  !mqttConfigured
                    ? "text-slate-400"
                    : mqttConnected
                      ? "text-emerald-400"
                      : "text-rose-400"
                }
              >
                {!mqttConfigured
                  ? "Not configured"
                  : mqttConnected
                    ? "Connected"
                    : "Disconnected"}
              </span>
            </p>
          </div>
          {!connected ? (
            <p className="mt-2 text-xs text-slate-400">
              Start the app with <code className="rounded bg-slate-800 px-1">npm run dev</code> so
              Socket.IO and MQTT run on this server. Plain{" "}
              <code className="rounded bg-slate-800 px-1">next dev</code> will not attach MQTT.
            </p>
          ) : null}
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
            <p>
              Last voice command:{" "}
              <span className="font-medium text-slate-100">{lastVoiceCommand || "—"}</span>
            </p>
            <p className="mt-1">
              Last typed command:{" "}
              <span className="font-medium text-slate-100">{lastTextCommand || "—"}</span>
            </p>
          </div>
          {error ? <p className="mt-3 text-sm text-rose-400">{error}</p> : null}

          <section className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-4">
            <h3 className="text-sm font-semibold text-slate-100">ESP → website (status)</h3>
            <p className="mt-1 text-xs text-slate-500">
              Broker subscription: <code className="rounded bg-slate-900 px-1">sensor/#</code>. Match your
              firmware topics below.
            </p>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-slate-400">
              <li>
                <code className="text-slate-300">sensor/smoke</code>,{" "}
                <code className="text-slate-300">sensor/pir1</code>,{" "}
                <code className="text-slate-300">sensor/pir2</code>,{" "}
                <code className="text-slate-300">sensor/servo</code>
              </li>
              <li>
                Relays: <code className="text-slate-300">sensor/light/1/status</code>,{" "}
                <code className="text-slate-300">sensor/light/2/status</code>
              </li>
              <li>
                Buzzer state: <code className="text-slate-300">sensor/buzzer/status</code>
              </li>
            </ul>
            <h3 className="mt-4 text-sm font-semibold text-slate-100">Website → ESP (commands)</h3>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-slate-400">
              <li>
                <code className="text-slate-300">sensor/light/1</code>,{" "}
                <code className="text-slate-300">sensor/light/2</code>,{" "}
                <code className="text-slate-300">sensor/light/all</code> (ON/OFF)
              </li>
              <li>
                Silence alarm: <code className="text-slate-300">sensor/buzzer</code> payload{" "}
                <code className="text-slate-300">OFF</code>
              </li>
            </ul>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  { label: "Light 1", value: state.light1, st: "sensor/light/1/status" },
                  { label: "Light 2", value: state.light2, st: "sensor/light/2/status" },
                  { label: "Light 3", value: state.light3, st: "sensor/light/3/status" },
                  { label: "Buzzer", value: state.buzzer, st: "sensor/buzzer/status" },
                ] as const
              ).map((row) => (
                <div key={row.label} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2">
                  <p className="text-xs text-slate-400">{row.label}</p>
                  <p className={`text-sm font-bold ${getStatusColor(String(row.value))}`}>{row.value}</p>
                  <p className="mt-1 truncate text-[10px] text-slate-600" title={row.st}>
                    {row.st}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {showAddCustom ? (
            <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/70 p-4">
              <h3 className="text-sm font-semibold text-slate-100">Add Custom Device / Sensor</h3>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <input
                  value={customForm.name}
                  onChange={(event) =>
                    setCustomForm((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder="Device name"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  value={customForm.topic}
                  onChange={(event) =>
                    setCustomForm((prev) => ({ ...prev, topic: event.target.value }))
                  }
                  placeholder="MQTT topic (e.g. sensor/pir3)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
                <select
                  value={customForm.mode}
                  onChange={(event) =>
                    setCustomForm((prev) => ({
                      ...prev,
                      mode: event.target.value as CustomMode,
                    }))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="SUBSCRIBE">Subscribe</option>
                  <option value="PUBLISH">Publish</option>
                  <option value="BOTH">Both</option>
                </select>
                <input
                  value={customForm.defaultPayload}
                  onChange={(event) =>
                    setCustomForm((prev) => ({
                      ...prev,
                      defaultPayload: event.target.value,
                    }))
                  }
                  placeholder="Default publish payload (optional)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="rounded-md bg-emerald-500 px-3 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-400 disabled:opacity-40"
                  onClick={() => void saveCustomDevice()}
                  disabled={savingCustom}
                >
                  {savingCustom ? "Saving..." : "Add"}
                </button>
                <button
                  type="button"
                  className="rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800"
                  onClick={() => setShowAddCustom(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </header>

        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">Voice &amp; text commands</h2>
              <p className="mt-1 text-xs text-slate-400">
                Commands route through Socket.IO to MQTT instantly — same path as manual buttons.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-lg border border-rose-400 px-4 py-2 text-sm font-medium text-rose-100 hover:bg-rose-500/10 disabled:opacity-40"
                onClick={masterAllOff}
              >
                ALL OFF
              </button>
              <button
                type="button"
                className="rounded-lg border border-emerald-400 px-4 py-2 text-sm font-medium text-emerald-100 hover:bg-emerald-500/10 disabled:opacity-40"
                onClick={masterAllOn}
              >
                ALL ON (lights + fan)
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button
              type="button"
              aria-pressed={listening}
              aria-label={listening ? "Stop listening" : "Start voice command"}
              disabled={voiceSupported === false}
              onClick={toggleListening}
              className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 text-2xl transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed disabled:opacity-40 ${
                listening
                  ? "animate-pulse border-emerald-400 bg-emerald-500/25 shadow-[0_0_28px_rgba(52,211,153,0.55)]"
                  : "border-slate-500 bg-slate-800 hover:bg-slate-700"
              }`}
            >
              🎤
            </button>
            <div className="flex min-w-[220px] flex-1 flex-col gap-2">
              <label htmlFor="text-command" className="text-xs uppercase tracking-wide text-slate-400">
                Type a command
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="text-command"
                  value={textCmd}
                  onChange={(event) => setTextCmd(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submitTextCommand();
                    }
                  }}
                  placeholder='e.g. "light 1 on", "door open", "all off"'
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={submitTextCommand}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-400"
                >
                  Send
                </button>
              </div>
            </div>
          </div>

          {voiceSupported === false ? (
            <p className="mt-4 text-sm text-amber-300">
              This browser does not expose the Web Speech API. Try Chrome or Edge with microphone
              permission enabled.
            </p>
          ) : null}

          {listening ? (
            <p className="mt-4 text-sm text-emerald-300">Listening… speaking stops after 5 seconds of silence.</p>
          ) : null}

          {lastVoiceDisplay ? (
            <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm text-slate-100">
              Heard: <span className="font-semibold text-white">{lastVoiceDisplay}</span>
            </p>
          ) : null}

          {nlError ? <p className="mt-3 text-sm text-amber-300">{nlError}</p> : null}

          <div className="mt-6 border-t border-slate-800 pt-4">
            <h3 className="text-sm font-semibold text-slate-200">Recent commands</h3>
            {commandHistory.length ? (
              <ol className="mt-3 space-y-2 text-sm text-slate-300">
                {commandHistory.map((entry, index) => (
                  <li key={`${entry}-${index}`} className="flex gap-2">
                    <span className="text-slate-500">{index + 1}.</span>
                    <span>{entry}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-xs text-slate-500">Your last five commands appear here.</p>
            )}
          </div>
        </section>

        <div className="grid gap-4 md:grid-cols-4">
          {(["LIGHT_1", "LIGHT_2", "LIGHT_3", "LIGHT_ALL"] as const).map(
            (commandKey) => (
              <section
                key={commandKey}
                className="rounded-2xl border border-slate-700 bg-slate-900 p-5"
              >
                <h2 className="text-lg font-medium">{COMMAND_LABELS[commandKey]}</h2>
                <p className="mt-2 text-xs text-slate-400">
                  Command (site → ESP): {COMMAND_TOPICS[commandKey]}
                </p>
                {commandKey === "LIGHT_1" || commandKey === "LIGHT_2" || commandKey === "LIGHT_3" ? (
                  <p className="mt-1 text-xs text-slate-500">
                    ESP status:{" "}
                    {commandKey === "LIGHT_1"
                      ? "sensor/light/1/status"
                      : commandKey === "LIGHT_2"
                        ? "sensor/light/2/status"
                        : "sensor/light/3/status"}
                  </p>
                ) : null}
                {commandKey !== "LIGHT_ALL" ? (
                  (() => {
                    const key = COMMAND_STATE_KEY[commandKey];
                    const value = key ? state[key] : "N/A";
                    return (
                  <p
                    className={`mt-1 text-sm font-semibold ${getStatusColor(String(value ?? ""))}`}
                  >
                    Status: {value}
                  </p>
                    );
                  })()
                ) : null}
                <div className="mt-4 flex gap-2">
                  {getCommandOptions(commandKey).map((action) => (
                    <button
                      key={action}
                      className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50"
                      onClick={() => sendCommand(commandKey, action)}
                      type="button"
                      disabled={!canControl(commandKey)}
                    >
                      {action}
                    </button>
                  ))}
                </div>
              </section>
            )
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {(["WINDOW", "FAN"] as const).map((commandKey) => (
            <section
              key={commandKey}
              className="rounded-2xl border border-slate-700 bg-slate-900 p-5"
            >
              <h2 className="text-lg font-medium">{COMMAND_LABELS[commandKey]}</h2>
              <p className="mt-2 text-xs text-slate-400">
                MQTT topic: {COMMAND_TOPICS[commandKey]}
              </p>
              {(() => {
                const key = COMMAND_STATE_KEY[commandKey];
                const value = key ? state[key] : "N/A";
                return (
              <p
                className={`mt-1 text-sm font-semibold ${getStatusColor(String(value ?? ""))}`}
              >
                Status: {value}
              </p>
                );
              })()}
              <div className="mt-4 flex gap-2">
                {getCommandOptions(commandKey).map((action) => (
                  <button
                    key={action}
                    className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-50"
                    onClick={() => sendCommand(commandKey, action)}
                    type="button"
                    disabled={!canControl(commandKey)}
                  >
                    {action}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-lg font-medium">Door (Passcode + Relay + Push/Pull Servo)</h2>
          <p className="mt-2 text-xs text-slate-400">
            Site to ESP: <code className="rounded bg-slate-950 px-1">sensor/door/passcode</code> and{" "}
            <code className="rounded bg-slate-950 px-1">sensor/door/command</code>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            ESP to site: <code className="rounded bg-slate-950 px-1">sensor/door/status</code>,{" "}
            <code className="rounded bg-slate-950 px-1">sensor/door/access</code>,{" "}
            <code className="rounded bg-slate-950 px-1">sensor/door/relay</code>,{" "}
            <code className="rounded bg-slate-950 px-1">sensor/door/servo</code>
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                { label: "Door Status", value: state.door },
                { label: "Access", value: displayEspMqttValue(state.doorAccess) },
                { label: "Relay", value: displayEspMqttValue(state.doorRelay) },
                { label: "Servo (Push/Pull)", value: displayEspMqttValue(state.doorServo) },
              ] as const
            ).map((row) => (
              <div key={row.label} className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2">
                <p className="text-xs text-slate-400">{row.label}</p>
                <p className={`mt-1 text-sm font-bold ${getEspSensorColor(String(row.value))}`}>
                  {row.value}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-[220px]">
              <label className="block text-xs uppercase tracking-wide text-slate-400">
                Door passcode
              </label>
              <input
                type="password"
                value={doorPasscode}
                onChange={(event) => setDoorPasscode(event.target.value)}
                placeholder="Enter passcode"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              className="rounded-md border border-emerald-400 px-3 py-2 text-sm font-medium text-emerald-100 hover:bg-emerald-500/10 disabled:opacity-40"
              onClick={() => sendDoorSecuredAction("OPEN")}
              disabled={!canControl("DOOR") || doorAttempts >= 3}
            >
              Open Door (Relay ON)
            </button>
            <button
              type="button"
              className="rounded-md border border-rose-400 px-3 py-2 text-sm font-medium text-rose-100 hover:bg-rose-500/10 disabled:opacity-40"
              onClick={() => sendDoorSecuredAction("CLOSE")}
              disabled={!canControl("DOOR") || doorAttempts >= 3}
            >
              Close Door (Relay OFF)
            </button>
            <button
              type="button"
              className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800"
              onClick={() => {
                setDoorAttempts(0);
                setError("");
              }}
            >
              Reset Attempts
            </button>
          </div>
          <p className={`mt-3 text-sm ${doorAttempts >= 3 ? "text-rose-300" : "text-slate-400"}`}>
            Attempts: {doorAttempts}/3{" "}
            {doorAttempts >= 3
              ? "passcode incorrect 3 times, access denied."
              : "if passcode is incorrect, try again (max 3)."}
          </p>
        </section>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">LED (Unauthorized Alert)</h2>
            <p className="mt-1 text-xs text-slate-400">MQTT topic: sensor/alert/led</p>
            <p className={`mt-2 text-lg font-bold ${getStatusColor(state.led)}`}>
              {state.led}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Automatic status only. Controlled by unauthorized detection logic.
            </p>
          </section>
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">Buzzer (smoke / alerts)</h2>
            <p className="mt-1 text-xs text-slate-400">
              ESP → site status: <code className="rounded bg-slate-950 px-1">sensor/buzzer/status</code>
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Site → ESP command: <code className="rounded bg-slate-950 px-1">sensor/buzzer</code> (e.g.{" "}
              <code className="rounded bg-slate-950 px-1">OFF</code> to stop sounding)
            </p>
            <p className={`mt-2 text-lg font-bold ${getStatusColor(state.buzzer)}`}>
              {state.buzzer}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              While smoke is detected the site may auto-send ON once; you can silence from here with OFF.
            </p>
            <button
              type="button"
              className={`mt-3 rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-40 ${
                state.buzzer === "OFF"
                  ? "border-emerald-500 bg-emerald-600/20 text-emerald-100 hover:bg-emerald-600/30"
                  : buzzerOffPending
                    ? "border-sky-400 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                    : "border-amber-400 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20"
              }`}
              onClick={() => {
                sendCommand("BUZZER", "OFF");
                setBuzzerOffPending(true);
              }}
              disabled={!canControl("BUZZER")}
            >
              {state.buzzer === "OFF"
                ? "Buzzer OFF (idle)"
                : buzzerOffPending
                  ? "Sending OFF…"
                  : "Turn OFF buzzer (MQTT → ESP)"}
            </button>
          </section>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">PIR 1</h2>
            <p className="mt-1 text-xs text-slate-400">
              ESP → site: <code className="rounded bg-slate-950 px-1">sensor/pir1</code> (subscribed via{" "}
              <code className="rounded bg-slate-950 px-1">sensor/#</code>)
            </p>
            <p
              className={`mt-2 break-words text-lg font-bold ${getEspSensorColor(state.pir1)}`}
              title={displayEspMqttValue(state.pir1)}
            >
              {displayEspMqttValue(state.pir1)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Latest MQTT payload from device</p>
          </section>
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">PIR 2</h2>
            <p className="mt-1 text-xs text-slate-400">
              ESP → site: <code className="rounded bg-slate-950 px-1">sensor/pir2</code>
            </p>
            <p
              className={`mt-2 break-words text-lg font-bold ${getEspSensorColor(state.pir2)}`}
              title={displayEspMqttValue(state.pir2)}
            >
              {displayEspMqttValue(state.pir2)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Latest MQTT payload from device</p>
          </section>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">Servo</h2>
            <p className="mt-1 text-xs text-slate-400">
              ESP → site: <code className="rounded bg-slate-950 px-1">sensor/servo</code>
            </p>
            <p
              className={`mt-2 break-words text-lg font-bold ${getEspSensorColor(state.servo)}`}
              title={displayEspMqttValue(state.servo)}
            >
              {displayEspMqttValue(state.servo)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Latest MQTT payload from device</p>
          </section>
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-lg font-medium">Smoke Sensor</h2>
            <p className="mt-1 text-xs text-slate-400">
              ESP → site: <code className="rounded bg-slate-950 px-1">sensor/smoke</code>
            </p>
            <p
              className={`mt-2 break-words text-lg font-bold ${getEspSensorColor(state.smoke)}`}
              title={displayEspMqttValue(state.smoke)}
            >
              {displayEspMqttValue(state.smoke)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Latest MQTT payload from device</p>
          </section>
        </div>

        {customDevices.length ? (
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-medium">Custom Devices / Sensors</h2>
              <span className="text-xs text-slate-400">{customDevices.length} configured</span>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {customDevices.map((device) => {
                const latestValue = state.customTopics?.[device.topic] ?? "N/A";
                const canPublish =
                  (device.mode === "PUBLISH" || device.mode === "BOTH") &&
                  currentUser.role === "ADMIN";
                const isEditing = editingDeviceId === device._id;
                return (
                  <article
                    key={device._id}
                    className="rounded-xl border border-slate-700 bg-slate-950/60 p-4"
                  >
                    {!isEditing ? (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="text-base font-semibold">{device.name}</h3>
                          {currentUser.role === "ADMIN" ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                className="rounded border border-slate-500 px-2 py-1 text-xs hover:bg-slate-800"
                                onClick={() => startEditDevice(device)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="rounded border border-rose-400 px-2 py-1 text-xs text-rose-100 hover:bg-rose-500/10 disabled:opacity-40"
                                onClick={() => void deleteCustomDevice(device)}
                                disabled={deleteBusyId === device._id}
                              >
                                {deleteBusyId === device._id ? "…" : "Delete"}
                              </button>
                            </div>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-slate-400">Topic: {device.topic}</p>
                        <p className="mt-1 text-xs text-slate-400">Mode: {device.mode}</p>
                        <p
                          className={`mt-2 text-sm font-semibold ${getStatusColor(
                            String(latestValue)
                          )}`}
                          suppressHydrationWarning
                        >
                          Latest: {String(latestValue)}
                        </p>
                        {canPublish ? (
                          <div className="mt-3 space-y-2">
                            <label className="block text-xs uppercase tracking-wide text-slate-400">
                              Payload to publish
                            </label>
                            <input
                              value={publishDraft[device._id] ?? ""}
                              onChange={(event) =>
                                setPublishDraft((prev) => ({
                                  ...prev,
                                  [device._id]: event.target.value,
                                }))
                              }
                              placeholder="Plain text (e.g. ON) or JSON payload"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="rounded-md border border-emerald-400 px-3 py-2 text-sm text-emerald-100 hover:bg-emerald-500/10"
                                onClick={() => publishFromDraft(device)}
                              >
                                Send
                              </button>
                              <button
                                type="button"
                                className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:bg-slate-800"
                                onClick={() =>
                                  setPublishDraft((prev) => ({
                                    ...prev,
                                    [device._id]: device.defaultPayload ?? "",
                                  }))
                                }
                              >
                                Reset default
                              </button>
                              <button
                                type="button"
                                className="rounded-md border border-amber-400 px-3 py-2 text-sm text-amber-100 hover:bg-amber-500/10"
                                onClick={() => publishCustomDevice(device, "OFF")}
                              >
                                Quick OFF
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="space-y-2">
                        <h3 className="text-base font-semibold">Edit device</h3>
                        <input
                          value={editForm.name}
                          onChange={(event) =>
                            setEditForm((prev) => ({ ...prev, name: event.target.value }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                          placeholder="Name"
                        />
                        <input
                          value={editForm.topic}
                          onChange={(event) =>
                            setEditForm((prev) => ({ ...prev, topic: event.target.value }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                          placeholder="MQTT topic"
                        />
                        <select
                          value={editForm.mode}
                          onChange={(event) =>
                            setEditForm((prev) => ({
                              ...prev,
                              mode: event.target.value as CustomMode,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                        >
                          <option value="SUBSCRIBE">Subscribe</option>
                          <option value="PUBLISH">Publish</option>
                          <option value="BOTH">Both</option>
                        </select>
                        <input
                          value={editForm.defaultPayload}
                          onChange={(event) =>
                            setEditForm((prev) => ({
                              ...prev,
                              defaultPayload: event.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                          placeholder="Default publish payload"
                        />
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            className="rounded-md bg-emerald-500 px-3 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-400 disabled:opacity-40"
                            onClick={() => void saveEditedDevice(device._id)}
                            disabled={saveEditBusy}
                          >
                            {saveEditBusy ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            className="rounded-md border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800"
                            onClick={() => setEditingDeviceId(null)}
                            disabled={saveEditBusy}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-lg font-medium">Camera Status</h2>
          <p className="mt-1 text-xs text-slate-400">MQTT topic: sensor/camera</p>
          <p className={`mt-2 text-lg font-bold ${getStatusColor(state.camera)}`}>
            {state.camera === "ACTIVE" ? "Active" : "Disconnected"}
          </p>
        </section>

        <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-lg font-medium">Authorization Status</h2>
          <p className="mt-1 text-xs text-slate-400">
            MQTT topic: sensor/authorization/status
          </p>
          <p
            className={`mt-2 text-lg font-bold ${
              state.authorization === "AUTHORIZED"
                ? "text-emerald-400"
                : "text-rose-400"
            }`}
          >
            {state.authorization}
          </p>
        </section>
      </div>
    </div>
  );
}
