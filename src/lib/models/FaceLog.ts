import { Schema, model, models, InferSchemaType } from "mongoose";

const faceLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    faceAuthorizationId: {
      type: Schema.Types.ObjectId,
      ref: "FaceAuthorization",
      default: null,
    },
    status: {
      type: String,
      enum: ["granted", "denied", "temporary_access"],
      required: true,
    },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

export type FaceLogDoc = InferSchemaType<typeof faceLogSchema> & { _id: string };
export const FaceLogModel = models.FaceLog || model("FaceLog", faceLogSchema);
