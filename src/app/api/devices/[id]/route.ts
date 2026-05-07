import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { USER_ROLES } from "@/lib/constants";
import { DeviceModel } from "@/lib/models/Device";
import { requireRoles } from "@/lib/rbac";
import { apiError, apiSuccess } from "@/lib/http";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getMqttService } = require("../../../../server/mqttSingleton.cjs") as {
  getMqttService: () => null | {
    registerCustomDevice: (d: { topic: string; mode: string }) => unknown;
    unregisterCustomTopic: (topic: string) => unknown;
    syncCustomDeviceSubscription: (
      prev: { topic?: string; mode?: string },
      next: { topic?: string; mode?: string }
    ) => unknown;
  };
};

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } | Promise<{ id: string }> }
) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();

  const { id } = await Promise.resolve(context.params);
  const existing = await DeviceModel.findById(id);
  if (!existing) return apiError("Device not found.", 404);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError("Invalid JSON.", 400);
  }

  const patch: Record<string, unknown> = {};
  if (typeof body.name === "string") patch.name = body.name.trim();
  if (typeof body.type === "string") patch.type = body.type.trim();
  if (typeof body.topic === "string") patch.topic = body.topic.trim();
  if (typeof body.defaultPayload === "string") patch.defaultPayload = body.defaultPayload.trim();

  if (typeof body.mode === "string") {
    const m = body.mode.toUpperCase();
    if (!["SUBSCRIBE", "PUBLISH", "BOTH"].includes(m)) {
      return apiError("mode must be SUBSCRIBE, PUBLISH, or BOTH.", 400);
    }
    patch.mode = m;
  }

  if (typeof body.isOn === "boolean") patch.isOn = body.isOn;

  if (!Object.keys(patch).length) {
    return apiError("No valid fields to update.", 400);
  }

  if (patch.topic !== undefined && !String(patch.topic).trim()) {
    return apiError("topic cannot be empty.", 400);
  }

  const prevTopic = String(existing.topic || "").trim();
  const prevMode = String(existing.mode || "SUBSCRIBE").toUpperCase();

  const mqtt = getMqttService();
  if (mqtt?.syncCustomDeviceSubscription) {
    mqtt.syncCustomDeviceSubscription(
      { topic: prevTopic, mode: prevMode },
      {
        topic: String(patch.topic !== undefined ? patch.topic : prevTopic),
        mode: String(patch.mode !== undefined ? patch.mode : prevMode),
      }
    );
  }

  Object.assign(existing, patch);
  existing.lastUpdatedBy = gate.user?.userId;
  await existing.save();

  return apiSuccess({ device: existing });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } | Promise<{ id: string }> }
) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();

  const { id } = await Promise.resolve(context.params);
  const device = await DeviceModel.findById(id);
  if (!device) return apiError("Device not found.", 404);

  const topic = String(device.topic || "").trim();
  const mode = String(device.mode || "SUBSCRIBE").toUpperCase();
  const mqtt = getMqttService();
  if (topic && (mode === "SUBSCRIBE" || mode === "BOTH") && mqtt?.unregisterCustomTopic) {
    mqtt.unregisterCustomTopic(topic);
  }

  await DeviceModel.deleteOne({ _id: id });
  return apiSuccess({ deleted: true });
}
