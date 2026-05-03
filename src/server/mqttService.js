/* eslint-disable @typescript-eslint/no-require-imports */
const mqtt = require("mqtt");
const { COMMANDS, SENSOR_TOPIC_PREFIX, TOPIC_TO_STATE_KEY } = require("./topics");

const DEFAULT_STATE = {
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

function normalizeAction(action, commandKey) {
  const normalized = String(action || "").toUpperCase();
  const validActions = COMMANDS[commandKey]?.actions ?? [];
  if (!validActions.length) return normalized;
  if (validActions.includes(normalized)) return normalized;
  if (validActions.includes("OFF")) {
    return "OFF";
  }
  return validActions[0];
}

function createMqttService({ onStateChange }) {
  const protocol = process.env.MQTT_PROTOCOL || "mqtts";
  const host = process.env.MQTT_HOST;
  const port = Number(process.env.MQTT_PORT || 8883);
  const mqttUrl = process.env.MQTT_URL || (host ? `${protocol}://${host}:${port}` : "");
  const username = process.env.MQTT_USERNAME;
  const password = process.env.MQTT_PASSWORD;

  const state = { ...DEFAULT_STATE, mqttConfigured: Boolean(mqttUrl) };
  let client = null;

  function emitState() {
    onStateChange({ ...state });
  }

  function setMqttConnected(next) {
    if (state.mqttConnected === next) return;
    state.mqttConnected = next;
    emitState();
  }

  function updateStateByTopic(topic, action) {
    const stateKey = TOPIC_TO_STATE_KEY[topic];
    if (!stateKey) return;
    if (stateKey === "authorization") {
      state.authorization = String(action || "").toUpperCase();
    } else {
      state[stateKey] = String(action || "").toUpperCase();
    }
    emitState();
  }

  function applyCommandState(commandKey, action) {
    if (commandKey === "LIGHT_ALL") {
      state.light1 = action;
      state.light2 = action;
      state.light3 = action;
      emitState();
      return;
    }

    if (commandKey === "LIGHT_1") state.light1 = action;
    if (commandKey === "LIGHT_2") state.light2 = action;
    if (commandKey === "LIGHT_3") state.light3 = action;
    if (commandKey === "DOOR") state.door = action;
    if (commandKey === "WINDOW") state.window = action;
    if (commandKey === "FAN") state.fan = action;
    emitState();
  }

  function connect() {
    if (!mqttUrl) {
      console.warn("MQTT broker URL not configured. Set MQTT_URL or MQTT_HOST.");
      state.mqttConfigured = false;
      setMqttConnected(false);
      emitState();
      return;
    }

    state.mqttConfigured = true;
    emitState();

    client = mqtt.connect(mqttUrl, {
      username,
      password,
      reconnectPeriod: 1000,
      clientId: `homeauto_${Math.random().toString(16).slice(2)}`,
    });

    client.on("connect", () => {
      setMqttConnected(true);
      client.subscribe(`${SENSOR_TOPIC_PREFIX}/#`, { qos: 0 }, (err) => {
        if (err) {
          console.error("MQTT subscribe error:", err.message);
        }
      });
    });

    client.on("message", (topic, payload) => {
      const action = payload.toString();
      updateStateByTopic(topic, action);
    });

    client.on("error", (err) => {
      console.error("MQTT connection error:", err.message);
    });

    client.on("close", () => {
      setMqttConnected(false);
    });

    client.on("offline", () => {
      setMqttConnected(false);
    });

    client.on("reconnect", () => {
      setMqttConnected(Boolean(client?.connected));
    });
  }

  function publishCommand(commandKey, action) {
    const commandConfig = COMMANDS[commandKey];
    if (!commandConfig) {
      throw new Error("Unsupported command.");
    }

    const normalizedAction = normalizeAction(action, commandKey);
    applyCommandState(commandKey, normalizedAction);

    if (!client || !client.connected) {
      setMqttConnected(false);
      return;
    }

    client.publish(commandConfig.topic, normalizedAction, { qos: 0 }, (err) => {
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
