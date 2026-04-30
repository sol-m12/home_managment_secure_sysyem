import { NextRequest } from "next/server";
import { USER_ROLES, UserRole } from "@/lib/constants";
import { getRequestUser } from "@/lib/auth";
import { apiError } from "@/lib/http";

export async function requireRoles(req: NextRequest, roles: UserRole[]) {
  const user = await getRequestUser(req);
  if (!user) return { user: null, response: apiError("Unauthorized", 401) };

  if (user.role === USER_ROLES.GUEST && user.guestExpiryDate) {
    const isExpired = new Date(user.guestExpiryDate) < new Date();
    if (isExpired) {
      return {
        user: null,
        response: apiError("Guest access expired. Contact admin.", 403),
      };
    }
  }

  if (!roles.includes(user.role)) {
    return { user: null, response: apiError("Forbidden", 403) };
  }

  return { user, response: null };
}
