/* eslint-disable @typescript-eslint/no-require-imports */
const http = require("http");
const next = require("next");
const { Server } = require("socket.io");
const { createMqttService } = require("./src/server/mqttService");
const { setupSocketHandlers } = require("./src/server/socketHandlers");

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT || 3000);

const app = next({ dev, hostname, port });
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

    setupSocketHandlers({ io, mqttService });
    mqttService.connect();

    server.listen(port, hostname, () => {
      console.log(`Server ready on http://${hostname}:${port}`);
    });
  })
  .catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
  });
