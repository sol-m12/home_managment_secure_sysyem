/* eslint-disable @typescript-eslint/no-require-imports */
const { COMMANDS } = require("./topics");

function parseAuthTokenFromCookie(cookieHeader = "") {
  const chunks = cookieHeader.split(";").map((chunk) => chunk.trim());
  const tokenPair = chunks.find((chunk) => chunk.startsWith("auth_token="));
  if (!tokenPair) return null;
  return decodeURIComponent(tokenPair.slice("auth_token=".length));
}

async function verifySocketUser(socket) {
  const token = parseAuthTokenFromCookie(socket.handshake.headers.cookie);
  if (!token) return null;
  try {
    const { jwtVerify } = await import("jose");
    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET || "change-me-in-env"
    );
    const { payload } = await jwtVerify(token, secret);
    return payload;
  } catch {
    return null;
  }
}

function canExecuteCommand(userPayload, commandKey) {
  if (!userPayload) return false;
  if (userPayload.role === "ADMIN") return true;
  return false;
}

function setupSocketHandlers({ io, mqttService }) {
  io.on("connection", (socket) => {
    socket.emit("sensor-state", mqttService.getState());

    socket.on("sensor-command", async (command = {}) => {
      const commandKey = String(command.commandKey || "").toUpperCase();
      const action = String(command.action || "").toUpperCase();

      if (!COMMANDS[commandKey]) {
        socket.emit("command-error", "Invalid command key.");
        return;
      }

      const user = await verifySocketUser(socket);
      if (!canExecuteCommand(user, commandKey)) {
        socket.emit(
          "command-error",
          "Unauthorized. Login and ask admin for control permission."
        );
        return;
      }

      if (commandKey === "DOOR") {
        socket.emit(
          "command-error",
          "Door requires passcode. Use secured door controls."
        );
        return;
      }

      try {
        mqttService.publishCommand(commandKey, action);
      } catch (error) {
        socket.emit("command-error", error.message);
      }
    });

    socket.on("door-secured-action", async (payload = {}) => {
      const user = await verifySocketUser(socket);
      if (!canExecuteCommand(user, "DOOR")) {
        socket.emit(
          "command-error",
          "Unauthorized. Login and ask admin for control permission."
        );
        return;
      }

      const action = String(payload.action || "").toUpperCase();
      const passcode = String(payload.passcode || "").trim();
      if (!["OPEN", "CLOSE"].includes(action)) {
        socket.emit("command-error", "Door action must be OPEN or CLOSE.");
        return;
      }
      if (!passcode) {
        socket.emit("command-error", "Passcode is required.");
        return;
      }

      const result = mqttService.publishDoorSecuredAction?.({ passcode, action });
      if (!result?.ok) {
        const reason = String(result?.reason || "unknown");
        if (reason === "passcode-required") {
          socket.emit("command-error", "Passcode is required.");
        } else if (reason === "disconnected") {
          socket.emit("command-error", "MQTT disconnected.");
        } else {
          socket.emit("command-error", "Failed to send secure door command.");
        }
      }
    });

    socket.on("custom-device-register", async (payload = {}) => {
      const user = await verifySocketUser(socket);
      if (!user) {
        socket.emit("command-error", "Unauthorized.");
        return;
      }
      const topic = String(payload.topic || "").trim();
      const mode = String(payload.mode || "SUBSCRIBE").toUpperCase();
      if (!topic) {
        socket.emit("command-error", "Custom topic is required.");
        return;
      }
      mqttService.registerCustomDevice({ topic, mode });
      socket.emit("custom-device-registered", { topic, mode });
    });

    socket.on("custom-topic-publish", async (payload = {}) => {
      const user = await verifySocketUser(socket);
      if (!canExecuteCommand(user, "CUSTOM_TOPIC_PUBLISH")) {
        socket.emit("command-error", "Unauthorized.");
        return;
      }
      const topic = String(payload.topic || "").trim();
      const value = String(payload.payload || "").trim();
      if (!topic) {
        socket.emit("command-error", "Custom topic is required.");
        return;
      }
      const result = mqttService.publishCustomTopic(topic, value);
      if (!result?.ok) {
        socket.emit("command-error", `Publish failed: ${result?.reason || "unknown"}`);
      }
    });
  });
}

module.exports = {
  setupSocketHandlers,
};
