import { Schema, model, models, InferSchemaType } from "mongoose";
import { DEVICE_TYPES } from "@/lib/constants";

const deviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: DEVICE_TYPES, required: true },
    topic: { type: String, default: "", trim: true },
    mode: {
      type: String,
      enum: ["SUBSCRIBE", "PUBLISH", "BOTH"],
      default: "SUBSCRIBE",
    },
    defaultPayload: { type: String, default: "", trim: true },
    isOn: { type: Boolean, default: false },
    lastUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export type DeviceDoc = InferSchemaType<typeof deviceSchema> & { _id: string };
export const DeviceModel = models.Device || model("Device", deviceSchema);
