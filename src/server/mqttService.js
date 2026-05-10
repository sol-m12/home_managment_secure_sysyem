/* eslint-disable @typescript-eslint/no-require-imports */
const mqtt = require("mqtt");
const {
  COMMANDS,
  SENSOR_TOPIC_PREFIX,
  resolveTopicToStateKey,
  STATUS_TOPICS,
} = require("./topics");

const DEFAULT_STATE = {
  light1: "OFF",
  light2: "OFF",
  light3: "OFF",
  door: "CLOSE",
  doorAccess: "",
  doorServo: "",
  doorRelay: "",
  window: "CLOSE",
  fan: "OFF",
  led: "OFF",
  buzzer: "OFF",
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

function parseIncomingPayload(payload) {
  let raw = "";
  if (Buffer.isBuffer(payload)) {
    raw = payload.toString("utf8");
  } else if (payload instanceof Uint8Array) {
    raw = Buffer.from(payload).toString("utf8");
  } else if (typeof payload === "string") {
    raw = payload;
  } else {
    raw = String(payload ?? "");
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const first = trimmed[0];
  if (first === "{" || first === "[") {
    try {
      const j = JSON.parse(trimmed);
      if (typeof j === "string") return j.trim();
      if (j == null) return "";
      const pick =
        j.state ?? j.value ?? j.status ?? j.msg ?? j.message ?? j.data ?? j.payload;
      if (typeof pick === "string") return pick.trim();
      if (typeof pick === "number" || typeof pick === "boolean") return String(pick);
      if (pick && typeof pick === "object") {
        const inner = pick.value ?? pick.state ?? pick.status;
        if (typeof inner === "string") return inner.trim();
      }
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function extraMqttSubscriptions() {
  return String(process.env.MQTT_EXTRA_SUBSCRIPTIONS || "")
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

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
  const allowInsecureTls = String(process.env.MQTT_ALLOW_INSECURE || "").toLowerCase() === "true";

  const state = { ...DEFAULT_STATE, mqttConfigured: Boolean(mqttUrl) };
  let client = null;
  let tlsWarned = false;
  let smokeAlertActive = false;
  /** After user sends buzzer OFF during smoke, do not auto-republish ON until smoke clears. */
  let smokeBuzzerMuted = false;
  const dynamicSubscriptions = new Set();

  function emitState() {
    onStateChange({ ...state, customTopics: { ...state.customTopics } });
  }

  function setMqttConnected(next) {
    if (state.mqttConnected === next) return;
    state.mqttConnected = next;
    emitState();
  }

  function updateStateByTopic(topic, action) {
    const normalizedTopic = String(topic || "").trim();
    const stateKey = resolveTopicToStateKey(normalizedTopic);
    if (!stateKey) {
      state.customTopics[normalizedTopic] = String(action || "");
      emitState();
      return;
    }
    if (stateKey === "authorization") {
      state.authorization = String(action || "").toUpperCase();
    } else if (["pir1", "pir2", "servo", "smoke", "doorAccess", "doorServo", "doorRelay"].includes(stateKey)) {
      // Raw text from ESP (case preserved); shown on dashboard until next message.
      state[stateKey] = String(action ?? "").trim();
    } else {
      state[stateKey] = String(action || "").toUpperCase();
    }

    // Smoke: auto buzzer ON on new alarm; respect manual OFF (smokeBuzzerMuted) until NO_SMOKE.
    if (stateKey === "smoke") {
      const smokeState = String(action || "").trim().toUpperCase();
      if (smokeState === "SMOKE_DETECTED" && !smokeAlertActive) {
        smokeAlertActive = true;
        if (!smokeBuzzerMuted) {
          state.buzzer = "ON";
          if (client && client.connected) {
            client.publish(COMMANDS.BUZZER.topic, "ON", { qos: 0 });
          }
        }
      } else if (smokeState === "NO_SMOKE") {
        smokeAlertActive = false;
        smokeBuzzerMuted = false;
      }
    }

    emitState();
  }

  function subscribeTopic(topic) {
    const normalizedTopic = String(topic || "").trim();
    if (!normalizedTopic || normalizedTopic.startsWith(`${SENSOR_TOPIC_PREFIX}/`)) return;

    dynamicSubscriptions.add(normalizedTopic);

    if (!client || !client.connected) return;

    client.subscribe(normalizedTopic, { qos: 0 }, (err) => {
      if (err) {
        console.error("MQTT dynamic subscribe error:", err.message);
      }
    });
  }

  function unregisterCustomTopic(topic) {
    const normalizedTopic = String(topic || "").trim();
    if (!normalizedTopic) return;
    delete state.customTopics[normalizedTopic];
    dynamicSubscriptions.delete(normalizedTopic);
    emitState();
    if (client && client.connected && !normalizedTopic.startsWith(`${SENSOR_TOPIC_PREFIX}/`)) {
      client.unsubscribe(normalizedTopic);
    }
  }

  function syncCustomDeviceSubscription(prev = {}, next = {}) {
    const pt = String(prev.topic || "").trim();
    const pm = String(prev.mode || "SUBSCRIBE").toUpperCase();
    const nt = String(next.topic || "").trim();
    const nm = String(next.mode || "SUBSCRIBE").toUpperCase();

    const prevSub = Boolean(pt && (pm === "SUBSCRIBE" || pm === "BOTH"));
    const nextSub = Boolean(nt && (nm === "SUBSCRIBE" || nm === "BOTH"));

    if (prevSub && (!nextSub || pt !== nt)) {
      unregisterCustomTopic(pt);
    }

    if (nextSub && (!prevSub || pt !== nt)) {
      registerCustomDevice({ topic: nt, mode: nm });
    }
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
    if (commandKey === "BUZZER") {
      state.buzzer = action;
      if (action === "OFF" && String(state.smoke).trim().toUpperCase() === "SMOKE_DETECTED") {
        smokeBuzzerMuted = true;
      }
      if (action === "ON") {
        smokeBuzzerMuted = false;
      }
    }
    if (commandKey === "LED") state.led = action;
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
      rejectUnauthorized: allowInsecureTls ? false : undefined,
    });

    client.on("connect", () => {
      setMqttConnected(true);
      const subs = [`${SENSOR_TOPIC_PREFIX}/#`, ...extraMqttSubscriptions()];
      client.subscribe(subs, { qos: 0 }, (err) => {
        if (err) {
          console.error("MQTT subscribe error:", err.message);
        } else if (String(process.env.MQTT_DEBUG || "").toLowerCase() === "true") {
          console.info("[MQTT] Subscribed:", subs.join(", "));
        }
      });
      for (const topic of dynamicSubscriptions) {
        client.subscribe(topic, { qos: 0 });
      }
    });

    client.on("message", (topic, payload) => {
      const action = parseIncomingPayload(payload);
      if (String(process.env.MQTT_DEBUG || "").toLowerCase() === "true") {
        console.info("[MQTT]", topic, "→", action);
      }
      updateStateByTopic(topic, action);
    });

    client.on("error", (err) => {
      const msg = err?.message || "mqtt";
      if (
        msg.includes("unable to verify the first certificate") ||
        msg.includes("self signed certificate")
      ) {
        if (!tlsWarned) {
          console.error(
            "MQTT TLS certificate error. Set NODE_OPTIONS=--use-system-ca or MQTT_ALLOW_INSECURE=true (dev only)."
          );
          tlsWarned = true;
        }
        try {
          client.end(true);
        } catch {
          /* noop */
        }
        setMqttConnected(false);
        return;
      }
      console.error("MQTT connection error:", msg);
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

  function publishDoorSecuredAction({ passcode, action }) {
    const normalizedAction = normalizeAction(action, "DOOR");
    const code = String(passcode || "").trim();
    if (!code) return { ok: false, reason: "passcode-required" };
    if (!["OPEN", "CLOSE"].includes(normalizedAction)) {
      return { ok: false, reason: "invalid-action" };
    }
    if (!client || !client.connected) {
      setMqttConnected(false);
      return { ok: false, reason: "disconnected" };
    }

    client.publish(COMMANDS.DOOR_PASSCODE.topic, code, { qos: 0 });
    client.publish(COMMANDS.DOOR.topic, normalizedAction, { qos: 0 });
    return { ok: true };
  }

  function getState() {
    return { ...state, customTopics: { ...state.customTopics } };
  }

  function publishCustomTopic(topic, payload) {
    const normalizedTopic = String(topic || "").trim();
    const normalizedPayload = String(payload || "").trim();
    if (!normalizedTopic) return { ok: false, reason: "topic-required" };
    if (!client || !client.connected) {
      setMqttConnected(false);
      return { ok: false, reason: "disconnected" };
    }
    client.publish(normalizedTopic, normalizedPayload, { qos: 0 });
    state.customTopics[normalizedTopic] = normalizedPayload;
    emitState();
    return { ok: true };
  }

  function registerCustomDevice(device = {}) {
    const topic = String(device.topic || "").trim();
    const mode = String(device.mode || "SUBSCRIBE").toUpperCase();
    if (!topic) return { ok: false, reason: "topic-required" };
    if (mode === "SUBSCRIBE" || mode === "BOTH") {
      subscribeTopic(topic);
    }
    return { ok: true };
  }

  function publishSecurityState({ authorization, led, buzzer }) {
    const auth = String(authorization || state.authorization || "UNKNOWN").toUpperCase();
    const ledAction = String(led || state.led || "OFF").toUpperCase();
    const buzzerAction = String(buzzer || state.buzzer || "OFF").toUpperCase();

    state.authorization = auth;
    state.led = ledAction;
    state.buzzer = buzzerAction;
    emitState();

    if (!client || !client.connected) {
      setMqttConnected(false);
      return { ok: false, reason: "disconnected" };
    }

    client.publish(STATUS_TOPICS.AUTHORIZATION, auth, { qos: 0 });
    client.publish(STATUS_TOPICS.LED, ledAction, { qos: 0 });
    client.publish(STATUS_TOPICS.BUZZER, buzzerAction, { qos: 0 });
    // Compatibility topics requested for ESP direct actuation.
    client.publish("sensor/led", ledAction, { qos: 0 });
    client.publish("sensor/buzzer", buzzerAction, { qos: 0 });
    return { ok: true };
  }

  return {
    connect,
    publishCommand,
    publishDoorSecuredAction,
    publishSecurityState,
    publishCustomTopic,
    registerCustomDevice,
    unregisterCustomTopic,
    syncCustomDeviceSubscription,
    getState,
  };
}

module.exports = {
  createMqttService,
};
