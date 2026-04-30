import { Schema, model, models, InferSchemaType } from "mongoose";

const securityAlertSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true },
    severity: { type: String, enum: ["low", "medium", "high"], default: "low" },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export type SecurityAlertDoc = InferSchemaType<typeof securityAlertSchema> & {
  _id: string;
};
export const SecurityAlertModel =
  models.SecurityAlert || model("SecurityAlert", securityAlertSchema);
