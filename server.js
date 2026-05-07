/* eslint-disable @typescript-eslint/no-require-imports */
const http = require("http");
const path = require("path");

/** Absolute path to this app (must match node_modules + tailwind here). */
const projectRoot = path.resolve(__dirname);
process.chdir(projectRoot);

const dev = process.env.NODE_ENV !== "production";
/** Parent-folder lockfiles can confuse Turbopack; clear so `webpack: true` can take effect. */
if (dev) {
  delete process.env.TURBOPACK;
}

const next = require("next");
const { Server } = require("socket.io");
const { createMqttService } = require("./src/server/mqttService");
const { setupSocketHandlers } = require("./src/server/socketHandlers");
const { setMqttService } = require("./src/server/mqttSingleton.cjs");

const listenHost = process.env.LISTEN_HOST || "0.0.0.0";
const nextHostname = process.env.NEXT_HOSTNAME || "localhost";
const port = Number(process.env.PORT || 3000);

// Turbopack dev resolves @import "tailwindcss" from the wrong monorepo root when a
// parent folder has package-lock.json (e.g. C:\Users\...\package-lock.json). Webpack dev avoids that.
const app = next({
  dev,
  hostname: nextHostname,
  port,
  dir: projectRoot,
  ...(dev ? { webpack: true } : {}),
});
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    const server = http.createServer((req, res) => handle(req, res));
    const io = new Server(server, {
      cors: {
        origin: process.env.SOCKET_IO_CORS_ORIGIN || "*",
      },
    });

    const mqttService = createMqttService({
      onStateChange: (state) => {
        io.emit("sensor-state", state);
      },
    });
    setMqttService(mqttService);

    setupSocketHandlers({ io, mqttService });
    mqttService.connect();

    server.listen(port, listenHost, () => {
      console.log(`Server ready on http://localhost:${port}`);
      console.log(`Alt URL: http://127.0.0.1:${port}`);
    });
  })
  .catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
  });
