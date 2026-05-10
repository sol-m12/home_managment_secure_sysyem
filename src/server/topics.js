const SENSOR_TOPIC_PREFIX = "sensor";
const SENSOR_TYPES = [
  "light",
  "door",
  "door_passcode",
  "door_access",
  "door_servo",
  "door_relay",
  "window",
  "fan",
  "led",
  "buzzer",
  "pir1",
  "pir2",
  "servo",
  "smoke",
  "camera",
];

function getSensorTopic(sensorType) {
  return `${SENSOR_TOPIC_PREFIX}/${sensorType}`;
}

const COMMANDS = {
  LIGHT_1: {
    topic: `${SENSOR_TOPIC_PREFIX}/light/1`,
    actions: ["ON", "OFF"],
  },
  LIGHT_2: {
    topic: `${SENSOR_TOPIC_PREFIX}/light/2`,
    actions: ["ON", "OFF"],
  },
  LIGHT_3: {
    topic: `${SENSOR_TOPIC_PREFIX}/light/3`,
    actions: ["ON", "OFF"],
  },
  LIGHT_ALL: {
    topic: `${SENSOR_TOPIC_PREFIX}/light/all`,
    actions: ["ON", "OFF"],
  },
  DOOR: {
    topic: `${SENSOR_TOPIC_PREFIX}/door/command`,
    actions: ["OPEN", "CLOSE"],
  },
  DOOR_PASSCODE: {
    topic: `${SENSOR_TOPIC_PREFIX}/door/passcode`,
    actions: [],
  },
  WINDOW: {
    topic: `${SENSOR_TOPIC_PREFIX}/window`,
    actions: ["OPEN", "CLOSE"],
  },
  FAN: {
    topic: `${SENSOR_TOPIC_PREFIX}/fan`,
    actions: ["ON", "OFF"],
  },
  LED: {
    topic: `${SENSOR_TOPIC_PREFIX}/led`,
    actions: ["ON", "OFF"],
  },
  BUZZER: {
    topic: `${SENSOR_TOPIC_PREFIX}/buzzer`,
    actions: ["ON", "OFF"],
  },
};

const STATUS_TOPICS = {
  LED: `${SENSOR_TOPIC_PREFIX}/alert/led`,
  BUZZER: `${SENSOR_TOPIC_PREFIX}/alert/buzzer`,
  AUTHORIZATION: `${SENSOR_TOPIC_PREFIX}/authorization/status`,
};

const TOPIC_TO_STATE_KEY = {
  [`${SENSOR_TOPIC_PREFIX}/light/1`]: "light1",
  [`${SENSOR_TOPIC_PREFIX}/light/1/status`]: "light1",
  [`${SENSOR_TOPIC_PREFIX}/light/2`]: "light2",
  [`${SENSOR_TOPIC_PREFIX}/light/2/status`]: "light2",
  [`${SENSOR_TOPIC_PREFIX}/light/3`]: "light3",
  [`${SENSOR_TOPIC_PREFIX}/light/3/status`]: "light3",
  [`${SENSOR_TOPIC_PREFIX}/door`]: "door",
  [`${SENSOR_TOPIC_PREFIX}/door/status`]: "door",
  [`${SENSOR_TOPIC_PREFIX}/door/access`]: "doorAccess",
  [`${SENSOR_TOPIC_PREFIX}/door/servo`]: "doorServo",
  [`${SENSOR_TOPIC_PREFIX}/door/relay`]: "doorRelay",
  [`${SENSOR_TOPIC_PREFIX}/window`]: "window",
  [`${SENSOR_TOPIC_PREFIX}/fan`]: "fan",
  [`${SENSOR_TOPIC_PREFIX}/led`]: "led",
  [`${SENSOR_TOPIC_PREFIX}/buzzer`]: "buzzer",
  [`${SENSOR_TOPIC_PREFIX}/buzzer/status`]: "buzzer",
  [`${SENSOR_TOPIC_PREFIX}/alert/led`]: "led",
  [`${SENSOR_TOPIC_PREFIX}/alert/buzzer`]: "buzzer",
  [`${SENSOR_TOPIC_PREFIX}/authorization/status`]: "authorization",
  [`${SENSOR_TOPIC_PREFIX}/pir1`]: "pir1",
  [`${SENSOR_TOPIC_PREFIX}/pir2`]: "pir2",
  [`${SENSOR_TOPIC_PREFIX}/servo`]: "servo",
  [`${SENSOR_TOPIC_PREFIX}/smoke`]: "smoke",
  [`${SENSOR_TOPIC_PREFIX}/camera`]: "camera",
};

const topicMapKeys = Object.keys(TOPIC_TO_STATE_KEY);

/**
 * ESP → website: map MQTT topic to dashboard state (trim, case-insensitive, parent paths).
 * e.g. sensor/light/1/status → light1; sensor/pir1/state → pir1 when parent is registered.
 */
function resolveTopicToStateKey(topic) {
  const raw = String(topic || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  if (TOPIC_TO_STATE_KEY[raw]) return TOPIC_TO_STATE_KEY[raw];
  const lower = raw.toLowerCase();
  for (const k of topicMapKeys) {
    if (k.toLowerCase() === lower) return TOPIC_TO_STATE_KEY[k];
  }
  let cur = raw;
  while (cur.includes("/")) {
    cur = cur.slice(0, cur.lastIndexOf("/"));
    if (!cur) break;
    if (TOPIC_TO_STATE_KEY[cur]) return TOPIC_TO_STATE_KEY[cur];
    const curLower = cur.toLowerCase();
    for (const k of topicMapKeys) {
      if (k.toLowerCase() === curLower) return TOPIC_TO_STATE_KEY[k];
    }
  }
  return null;
}

module.exports = {
  COMMANDS,
  STATUS_TOPICS,
  TOPIC_TO_STATE_KEY,
  resolveTopicToStateKey,
  SENSOR_TOPIC_PREFIX,
  SENSOR_TYPES,
  getSensorTopic,
};
