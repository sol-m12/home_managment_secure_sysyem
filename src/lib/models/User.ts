import { Schema, model, models, InferSchemaType } from "mongoose";
import { CONTROL_KEYS, USER_ROLES } from "@/lib/constants";

const userSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.FAMILY,
    },
    isActive: { type: Boolean, default: true },
    guestExpiryDate: { type: Date, default: null },
    allowedControls: {
      type: [String],
      enum: CONTROL_KEYS,
      default: [],
    },
  },
  { timestamps: true }
);

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: string };
export const UserModel = models.User || model("User", userSchema);
