let mqttService = null;

function setMqttService(service) {
  mqttService = service;
}

function getMqttService() {
  return mqttService;
}

module.exports = { setMqttService, getMqttService };
