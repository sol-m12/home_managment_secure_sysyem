import { NextRequest } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { apiError, apiSuccess } from "@/lib/http";

export async function GET(req: NextRequest) {
  const user = await getRequestUser(req);
  if (!user) return apiError("Unauthorized", 401);
  return apiSuccess({ user });
}
