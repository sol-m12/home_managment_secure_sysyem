/* eslint-disable @typescript-eslint/no-require-imports */
const { SENSOR_TYPES } = require("./topics");

function setupSocketHandlers({ io, mqttService }) {
  io.on("connection", (socket) => {
    socket.emit("sensor-state", mqttService.getState());

    socket.on("sensor-command", (command = {}) => {
      const sensorType = String(command.sensorType || "").toLowerCase();
      const action = String(command.action || "").toUpperCase();

      if (!SENSOR_TYPES.includes(sensorType)) {
        socket.emit("command-error", "Invalid sensor type.");
        return;
      }

      try {
        mqttService.publishCommand(sensorType, action);
      } catch (error) {
        socket.emit("command-error", error.message);
      }
    });
  });
}

module.exports = {
  setupSocketHandlers,
};
