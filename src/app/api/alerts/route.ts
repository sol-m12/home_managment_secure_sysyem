import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { USER_ROLES } from "@/lib/constants";
import { SecurityAlertModel } from "@/lib/models/SecurityAlert";
import { requireRoles } from "@/lib/rbac";
import { apiSuccess } from "@/lib/http";

export async function GET(req: NextRequest) {
  const gate = await requireRoles(req, [USER_ROLES.ADMIN, USER_ROLES.FAMILY]);
  if (gate.response) return gate.response;
  await connectToDB();
  const alerts = await SecurityAlertModel.find({}).sort({ createdAt: -1 }).limit(100);
  return apiSuccess({ alerts });
}
