import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { USER_ROLES } from "@/lib/constants";
import { FaceAuthorizationModel } from "@/lib/models/FaceAuthorization";
import { UserModel } from "@/lib/models/User";
import { requireRoles } from "@/lib/rbac";
import { apiError, apiSuccess } from "@/lib/http";

export async function GET(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();

  await FaceAuthorizationModel.updateMany(
    { isTemporary: true, expiresAt: { $lt: new Date() }, active: true },
    { active: false }
  );

  const faces = await FaceAuthorizationModel.find({}).sort({ createdAt: -1 });
  return apiSuccess({ faces });
}

export async function POST(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const { userId, label, imageUrl, isTemporary, expiresAt } = await req.json();
  if (!userId || !label || !imageUrl) {
    return apiError("userId, label and imageUrl are required.", 400);
  }
  if (isTemporary && !expiresAt) {
    return apiError("Temporary face access needs expiresAt.", 400);
  }

  const user = await UserModel.findById(userId);
  if (!user) return apiError("User not found.", 404);

  const face = await FaceAuthorizationModel.create({
    userId,
    label,
    imageUrl,
    isTemporary: Boolean(isTemporary),
    expiresAt: isTemporary ? new Date(expiresAt) : null,
    addedBy: gate.user?.userId,
  });
  return apiSuccess({ face }, 201);
}

export async function DELETE(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN]);
  if (gate.response) return gate.response;
  await connectToDB();
  const faceId = req.nextUrl.searchParams.get("faceId");
  if (!faceId) return apiError("faceId query param is required.", 400);
  await FaceAuthorizationModel.findByIdAndDelete(faceId);
  return apiSuccess({ removed: true });
}
