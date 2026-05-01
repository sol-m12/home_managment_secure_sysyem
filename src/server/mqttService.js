/* eslint-disable @typescript-eslint/no-require-imports */
const mqtt = require("mqtt");
const { SENSOR_TOPIC_PREFIX, SENSOR_TYPES, getSensorTopic } = require("./topics");

const DEFAULT_STATE = {
  light: "OFF",
  door: "CLOSE",
  window: "CLOSE",
};

function normalizeAction(sensorType, action) {
  const normalized = String(action || "").toUpperCase();

  if (sensorType === "light") {
    return normalized === "ON" ? "ON" : "OFF";
  }

  return normalized === "OPEN" ? "OPEN" : "CLOSE";
}

function createMqttService({ onStateChange }) {
  const protocol = process.env.MQTT_PROTOCOL || "mqtts";
  const host = process.env.MQTT_HOST;
  const port = Number(process.env.MQTT_PORT || 8883);
  const mqttUrl = process.env.MQTT_URL || (host ? `${protocol}://${host}:${port}` : "");
  const username = process.env.MQTT_USERNAME;
  const password = process.env.MQTT_PASSWORD;

  const state = { ...DEFAULT_STATE };
  let client = null;

  function emitState() {
    onStateChange({ ...state });
  }

  function updateSensorState(sensorType, action) {
    state[sensorType] = normalizeAction(sensorType, action);
    emitState();
  }

  function connect() {
    if (!mqttUrl) {
      console.warn("MQTT broker URL not configured. Set MQTT_URL or MQTT_HOST.");
      return;
    }

    client = mqtt.connect(mqttUrl, {
      username,
      password,
      reconnectPeriod: 1000,
      clientId: `homeauto_${Math.random().toString(16).slice(2)}`,
    });

    client.on("connect", () => {
      client.subscribe(`${SENSOR_TOPIC_PREFIX}/+`, { qos: 0 }, (err) => {
        if (err) {
          console.error("MQTT subscribe error:", err.message);
        }
      });
    });

    client.on("message", (topic, payload) => {
      const [, sensorType] = topic.split("/");
      if (!SENSOR_TYPES.includes(sensorType)) return;

      const action = payload.toString();
      updateSensorState(sensorType, action);
    });

    client.on("error", (err) => {
      console.error("MQTT connection error:", err.message);
    });
  }

  function publishCommand(sensorType, action) {
    if (!SENSOR_TYPES.includes(sensorType)) {
      throw new Error("Unsupported sensor type.");
    }

    const normalizedAction = normalizeAction(sensorType, action);
    updateSensorState(sensorType, normalizedAction);

    if (!client || !client.connected) {
      return;
    }

    client.publish(getSensorTopic(sensorType), normalizedAction, { qos: 0 }, (err) => {
      if (err) {
        console.error("MQTT publish error:", err.message);
      }
    });
  }

  function getState() {
    return { ...state };
  }

  return {
    connect,
    publishCommand,
    getState,
  };
}

module.exports = {
  createMqttService,
};
