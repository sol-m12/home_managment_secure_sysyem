/* eslint-disable @typescript-eslint/no-require-imports */
const { spawn } = require("child_process");
const path = require("path");

let backendProcess = null;
let starting = false;
let lastStartAttemptAt = 0;

function isAlive(proc) {
  return Boolean(proc && !proc.killed && proc.exitCode === null);
}

function backendUrl() {
  return process.env.CAMERA_STATUS_URL || "http://127.0.0.1:8080/status";
}

async function isBackendReachable() {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(backendUrl(), { cache: "no-store", signal: controller.signal });
    clearTimeout(t);
    return res.ok;
  } catch {
    return false;
  }
}

function startBackendProcess() {
  if (isAlive(backendProcess) || starting) return;

  const now = Date.now();
  if (now - lastStartAttemptAt < 3000) return;
  lastStartAttemptAt = now;
  starting = true;

  // In Next.js app routes, __dirname can point inside .next output.
  // Use process.cwd() so the path always resolves to workspace root.
  const projectRoot = process.cwd();
  const scriptPath = path.join(projectRoot, "ml", "sol.py");
  const python = process.env.PYTHON_EXE || "python";

  const child = spawn(python, [scriptPath], {
    cwd: projectRoot,
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
    stdio: "pipe",
    windowsHide: true,
  });
  backendProcess = child;

  child.stdout?.on("data", (data) => {
    const text = String(data || "").trim();
    if (text) console.log(`[camera-backend] ${text}`);
  });

  child.stderr?.on("data", (data) => {
    const text = String(data || "").trim();
    if (text) console.error(`[camera-backend] ${text}`);
  });

  child.once("spawn", () => {
    starting = false;
  });
  child.once("error", () => {
    starting = false;
  });
  child.once("close", () => {
    starting = false;
    if (backendProcess === child) backendProcess = null;
  });
}

async function ensureCameraBackendReady() {
  if (await isBackendReachable()) return true;
  startBackendProcess();

  // dlib/face_recognition can take a while to import on Windows; wait longer.
  const timeoutMs = 30000;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (await isBackendReachable()) return true;
  }
  return false;
}

module.exports = { ensureCameraBackendReady };
