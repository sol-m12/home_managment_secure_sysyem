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
  authorization: string;
  mqttConnected?: boolean;
  mqttConfigured?: boolean;
};

type CommandKey = DeviceCommandKey;

const INITIAL_STATE: SensorState = {
  light1: "OFF",
  light2: "OFF",
  light3: "OFF",
  door: "CLOSE",
  window: "CLOSE",
  fan: "OFF",
  led: "OFF",
  buzzer: "OFF",
  authorization: "UNKNOWN",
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
};

const COMMAND_TOPICS: Record<CommandKey, string> = {
  LIGHT_1: "sensor/light/1",
  LIGHT_2: "sensor/light/2",
  LIGHT_3: "sensor/light/3",
  LIGHT_ALL: "sensor/light/all",
  DOOR: "sensor/door",
  WINDOW: "sensor/window",
  FAN: "sensor/fan",
};

const COMMAND_STATE_KEY: Partial<Record<CommandKey, keyof SensorState>> = {
  LIGHT_1: "light1",
  LIGHT_2: "light2",
  LIGHT_3: "light3",
  DOOR: "door",
  WINDOW: "window",
  FAN: "fan",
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
  if (status === "ON" || status === "OPEN") return "text-emerald-400";
  return "text-rose-400";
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

  useEffect(() => {
    setVoiceSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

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

  const allowedControls = Array.isArray(currentUser?.allowedControls)
    ? currentUser.allowedControls
    : [];

  function canControl(commandKey: CommandKey) {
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
          <h1 className="text-2xl font-semibold">Sensor Control Dashboard</h1>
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
                  MQTT topic: {COMMAND_TOPICS[commandKey]}
                </p>
                {commandKey !== "LIGHT_ALL" ? (
                  (() => {
                    const key = COMMAND_STATE_KEY[commandKey];
                    const value = key ? state[key] : "N/A";
                    return (
                  <p
                    className={`mt-1 text-sm font-semibold ${getStatusColor(value)}`}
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

        <div className="grid gap-4 md:grid-cols-3">
          {(["DOOR", "WINDOW", "FAN"] as const).map((commandKey) => (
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
                className={`mt-1 text-sm font-semibold ${getStatusColor(value)}`}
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
            <h2 className="text-lg font-medium">Buzzer (Unauthorized Alert)</h2>
            <p className="mt-1 text-xs text-slate-400">MQTT topic: sensor/alert/buzzer</p>
            <p className={`mt-2 text-lg font-bold ${getStatusColor(state.buzzer)}`}>
              {state.buzzer}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Automatic status only. Controlled by unauthorized detection logic.
            </p>
          </section>
        </div>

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
