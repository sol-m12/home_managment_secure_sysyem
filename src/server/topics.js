const SENSOR_TOPIC_PREFIX = "sensor";
const SENSOR_TYPES = ["light", "door", "window"];

function getSensorTopic(sensorType) {
  return `${SENSOR_TOPIC_PREFIX}/${sensorType}`;
}

module.exports = {
  SENSOR_TOPIC_PREFIX,
  SENSOR_TYPES,
  getSensorTopic,
};
