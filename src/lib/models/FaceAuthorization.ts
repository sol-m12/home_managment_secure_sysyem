import { Schema, model, models, InferSchemaType } from "mongoose";

const faceAuthorizationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    label: { type: String, required: true, trim: true },
    imageUrl: { type: String, required: true },
    isTemporary: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    addedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export type FaceAuthorizationDoc = InferSchemaType<typeof faceAuthorizationSchema> & {
  _id: string;
};
export const FaceAuthorizationModel =
  models.FaceAuthorization || model("FaceAuthorization", faceAuthorizationSchema);
