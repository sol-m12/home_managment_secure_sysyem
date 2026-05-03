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
  if (!["FAMILY", "GUEST"].includes(String(userPayload.role))) return false;
  const allowedControls = Array.isArray(userPayload.allowedControls)
    ? userPayload.allowedControls
    : [];
  if (commandKey === "LIGHT_ALL") {
    return (
      allowedControls.includes("LIGHT_1") &&
      allowedControls.includes("LIGHT_2") &&
      allowedControls.includes("LIGHT_3")
    );
  }
  return allowedControls.includes(commandKey);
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

      try {
        mqttService.publishCommand(commandKey, action);
      } catch (error) {
        socket.emit("command-error", error.message);
      }
    });
  });
}

module.exports = {
  setupSocketHandlers,
};
