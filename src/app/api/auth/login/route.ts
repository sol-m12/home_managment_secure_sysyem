import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { connectToDB } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { loginSchema } from "@/lib/validations/auth";
import { signAuthToken } from "@/lib/auth";
import { apiError } from "@/lib/http";

export async function POST(req: NextRequest) {
  await connectToDB();
  const json = await req.json();
  const parsed = loginSchema.safeParse(json);
  if (!parsed.success) return apiError(parsed.error.message, 400);

  const { email, password } = parsed.data;
  const user = await UserModel.findOne({ email });
  if (!user) return apiError("Invalid email or password.", 401);

  if (user.role === "guest" && user.guestExpiryDate && user.guestExpiryDate < new Date()) {
    return apiError("Guest access has expired.", 403);
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return apiError("Invalid email or password.", 401);

  const token = await signAuthToken({
    userId: String(user._id),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    guestExpiryDate: user.guestExpiryDate?.toISOString() ?? null,
  });

  const res = NextResponse.json({
    success: true,
    data: {
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        guestExpiryDate: user.guestExpiryDate,
      },
    },
  });

  res.cookies.set("auth_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });

  return res;
}
