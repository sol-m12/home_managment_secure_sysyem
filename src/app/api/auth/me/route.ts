import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { getRequestUser } from "@/lib/auth";
import { UserModel } from "@/lib/models/User";
import { apiError, apiSuccess } from "@/lib/http";

export async function GET(req: NextRequest) {
  const tokenUser = await getRequestUser(req);
  if (!tokenUser) return apiError("Unauthorized", 401);

  try {
    await connectToDB();
    const dbUser = await UserModel.findById(tokenUser.userId).select({
      fullName: 1,
      email: 1,
      role: 1,
      guestExpiryDate: 1,
      allowedControls: 1,
      isActive: 1,
    });
    if (!dbUser) return apiError("Unauthorized", 401);

    return apiSuccess({
      user: {
        id: String(dbUser._id),
        fullName: dbUser.fullName,
        email: dbUser.email,
        role: dbUser.role,
        guestExpiryDate: dbUser.guestExpiryDate,
        allowedControls: dbUser.allowedControls ?? [],
        isActive: dbUser.isActive,
      },
    });
  } catch {
    return apiSuccess({
      user: {
        id: tokenUser.userId,
        fullName: tokenUser.fullName,
        email: tokenUser.email,
        role: tokenUser.role,
        guestExpiryDate: tokenUser.guestExpiryDate ?? null,
        allowedControls: tokenUser.allowedControls ?? [],
        isActive: true,
      },
    });
  }
}
