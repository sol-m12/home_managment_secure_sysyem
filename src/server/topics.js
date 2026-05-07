const SENSOR_TOPIC_PREFIX = "sensor";
const SENSOR_TYPES = [
  "light",
  "door",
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
    topic: `${SENSOR_TOPIC_PREFIX}/door`,
    actions: ["OPEN", "CLOSE"],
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
  [`${SENSOR_TOPIC_PREFIX}/light/2`]: "light2",
  [`${SENSOR_TOPIC_PREFIX}/light/3`]: "light3",
  [`${SENSOR_TOPIC_PREFIX}/door`]: "door",
  [`${SENSOR_TOPIC_PREFIX}/window`]: "window",
  [`${SENSOR_TOPIC_PREFIX}/fan`]: "fan",
  [`${SENSOR_TOPIC_PREFIX}/led`]: "led",
  [`${SENSOR_TOPIC_PREFIX}/buzzer`]: "buzzer",
  [`${SENSOR_TOPIC_PREFIX}/alert/led`]: "led",
  [`${SENSOR_TOPIC_PREFIX}/alert/buzzer`]: "buzzer",
  [`${SENSOR_TOPIC_PREFIX}/authorization/status`]: "authorization",
  [`${SENSOR_TOPIC_PREFIX}/pir1`]: "pir1",
  [`${SENSOR_TOPIC_PREFIX}/pir2`]: "pir2",
  [`${SENSOR_TOPIC_PREFIX}/servo`]: "servo",
  [`${SENSOR_TOPIC_PREFIX}/smoke`]: "smoke",
  [`${SENSOR_TOPIC_PREFIX}/camera`]: "camera",
};

module.exports = {
  COMMANDS,
  STATUS_TOPICS,
  TOPIC_TO_STATE_KEY,
  SENSOR_TOPIC_PREFIX,
  SENSOR_TYPES,
  getSensorTopic,
};
