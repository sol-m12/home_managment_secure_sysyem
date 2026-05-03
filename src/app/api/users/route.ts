import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { CONTROL_KEYS, USER_ROLES } from "@/lib/constants";
import { UserModel } from "@/lib/models/User";
import { SecurityAlertModel } from "@/lib/models/SecurityAlert";
import { requireRoles } from "@/lib/rbac";
import { apiError, apiSuccess } from "@/lib/http";

export async function GET(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const users = await UserModel.find({}, { passwordHash: 0 }).sort({ createdAt: -1 });
  return apiSuccess({ users });
}

export async function POST(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const { fullName, email, password, role, guestExpiryDate } = await req.json();

  if (!fullName || !email || !password || !role) {
    return apiError("fullName, email, password and role are required.", 400);
  }
  if (role === USER_ROLES.GUEST && !guestExpiryDate) {
    return apiError("Guest accounts must have expiry date.", 400);
  }
  const exists = await UserModel.findOne({ email });
  if (exists) return apiError("User already exists.", 409);

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await UserModel.create({
    fullName,
    email,
    passwordHash,
    role,
    guestExpiryDate: role === USER_ROLES.GUEST ? new Date(guestExpiryDate) : null,
    allowedControls: role === USER_ROLES.ADMIN ? [...CONTROL_KEYS] : [],
  });
  if (role === USER_ROLES.GUEST) {
    await SecurityAlertModel.create({
      title: "Guest access created",
      message: `${fullName} guest access expires on ${new Date(guestExpiryDate).toLocaleString()}.`,
      severity: "low",
      userId: user._id,
    });
  }
  return apiSuccess({ user }, 201);
}

export async function PATCH(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();

  const { userId, allowedControls, role } = await req.json();
  if (!userId) {
    return apiError("userId is required.", 400);
  }

  const update: {
    role?: string;
    allowedControls?: string[];
  } = {};

  if (role) {
    if (!Object.values(USER_ROLES).includes(role)) {
      return apiError("Invalid role value.", 400);
    }
    update.role = role;
  }

  if (allowedControls) {
    if (!Array.isArray(allowedControls)) {
      return apiError("allowedControls must be an array.", 400);
    }
    const invalid = allowedControls.find((key) => !CONTROL_KEYS.includes(key));
    if (invalid) {
      return apiError(`Invalid allowed control: ${invalid}`, 400);
    }
    update.allowedControls = allowedControls;
  }

  const user = await UserModel.findByIdAndUpdate(userId, update, { new: true });
  if (!user) return apiError("User not found.", 404);
  return apiSuccess({ user });
}
