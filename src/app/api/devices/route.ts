import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { USER_ROLES } from "@/lib/constants";
import { DeviceModel } from "@/lib/models/Device";
import { requireRoles } from "@/lib/rbac";
import { apiError, apiSuccess } from "@/lib/http";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getMqttService } = require("../../../server/mqttSingleton.cjs") as {
  getMqttService: () =>
    | null
    | { registerCustomDevice: (d: { topic: string; mode: string }) => unknown };
};

export async function GET() {
  await connectToDB();
  const devices = await DeviceModel.find({}).sort({ createdAt: 1 });
  return apiSuccess({ devices });
}

export async function PATCH(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const { id, isOn } = await req.json();
  if (!id || typeof isOn !== "boolean") {
    return apiError("id and isOn are required.", 400);
  }
  const device = await DeviceModel.findByIdAndUpdate(
    id,
    { isOn, lastUpdatedBy: gate.user?.userId },
    { new: true }
  );
  if (!device) return apiError("Device not found.", 404);
  return apiSuccess({ device });
}

export async function POST(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const { name, type, topic, mode, defaultPayload } = await req.json();
  if (!name || !type) return apiError("name and type are required.", 400);

  const allowedModes = ["SUBSCRIBE", "PUBLISH", "BOTH"] as const;
  const normalizedMode = String(mode || "SUBSCRIBE").toUpperCase();
  if (!allowedModes.includes(normalizedMode as (typeof allowedModes)[number])) {
    return apiError("mode must be SUBSCRIBE, PUBLISH, or BOTH.", 400);
  }

  const normalizedTopic = String(topic || "").trim();
  if (!normalizedTopic) {
    return apiError("topic is required.", 400);
  }

  const device = await DeviceModel.create({
    name,
    type,
    topic: normalizedTopic,
    mode: normalizedMode,
    defaultPayload: String(defaultPayload || "").trim(),
  });

  const mqtt = getMqttService();
  if (mqtt?.registerCustomDevice && (normalizedMode === "SUBSCRIBE" || normalizedMode === "BOTH")) {
    mqtt.registerCustomDevice({ topic: normalizedTopic, mode: normalizedMode });
  }

  return apiSuccess({ device }, 201);
}
