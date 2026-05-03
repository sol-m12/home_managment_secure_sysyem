import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { connectToDB } from "@/lib/db";
import { CONTROL_KEYS, USER_ROLES } from "@/lib/constants";
import { UserModel } from "@/lib/models/User";
import { SecurityAlertModel } from "@/lib/models/SecurityAlert";
import { signupSchema } from "@/lib/validations/auth";
import { signAuthToken } from "@/lib/auth";
import { apiError } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    await connectToDB();
  } catch {
    return apiError(
      "Cannot reach MongoDB. Start MongoDB and check MONGODB_URI in .env.local.",
      503
    );
  }

  const json = await req.json();
  const parsed = signupSchema.safeParse(json);
  if (!parsed.success) return apiError(parsed.error.message, 400);

  const { fullName, email, password, role, guestExpiryDate } = parsed.data;
  const existing = await UserModel.findOne({ email });
  if (existing) return apiError("User already exists.", 409);

  const usersCount = await UserModel.countDocuments();
  const effectiveRole = usersCount === 0 ? USER_ROLES.ADMIN : role;

  if (effectiveRole === USER_ROLES.GUEST && !guestExpiryDate) {
    return apiError("Guest account must have an expiry date.", 400);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await UserModel.create({
    fullName,
    email,
    passwordHash,
    role: effectiveRole,
    guestExpiryDate:
      effectiveRole === USER_ROLES.GUEST ? new Date(guestExpiryDate as string) : null,
    allowedControls: effectiveRole === USER_ROLES.ADMIN ? [...CONTROL_KEYS] : [],
  });

  if (effectiveRole === USER_ROLES.GUEST) {
    await SecurityAlertModel.create({
      title: "Guest account created",
      message: `${fullName} has temporary access until ${new Date(guestExpiryDate as string).toLocaleString()}.`,
      severity: "low",
      userId: user._id,
    });
  }

  const token = await signAuthToken({
    userId: String(user._id),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    guestExpiryDate: user.guestExpiryDate?.toISOString() ?? null,
    allowedControls: user.allowedControls ?? [],
  });

  const res = NextResponse.json(
    {
      success: true,
      data: {
        user: {
          id: String(user._id),
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          guestExpiryDate: user.guestExpiryDate,
          allowedControls: user.allowedControls ?? [],
        },
      },
    },
    { status: 201 }
  );

  res.cookies.set("auth_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });

  return res;
}
