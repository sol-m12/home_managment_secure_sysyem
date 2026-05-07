import { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/http";
import { getRequestUser } from "@/lib/auth";

type MqttApi = {
  publishSecurityState: (p: {
    authorization?: string;
    led?: string;
    buzzer?: string;
  }) => { ok: boolean; reason?: string };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getMqttService } = require("../../../../server/mqttSingleton.cjs") as {
  getMqttService: () => MqttApi | null;
};

export async function POST(req: NextRequest) {
  const user = await getRequestUser(req);
  if (!user) return apiError("Unauthorized", 401);

  let body: { led?: string; buzzer?: string };
  try {
    body = await req.json();
  } catch {
    return apiError("Invalid JSON.", 400);
  }

  const led = typeof body.led === "string" ? body.led.toUpperCase() : undefined;
  const buzzer = typeof body.buzzer === "string" ? body.buzzer.toUpperCase() : undefined;
  if (led && !["ON", "OFF"].includes(led)) return apiError("led must be ON/OFF", 400);
  if (buzzer && !["ON", "OFF"].includes(buzzer)) return apiError("buzzer must be ON/OFF", 400);
  if (!led && !buzzer) return apiError("Provide led and/or buzzer.", 400);

  const mqtt = getMqttService();
  if (!mqtt) return apiError("MQTT bridge unavailable.", 503);
  const result = mqtt.publishSecurityState({ led, buzzer });
  return apiSuccess({ applied: true, mqtt: result.ok, reason: result.reason });
}
