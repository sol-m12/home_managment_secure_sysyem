import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { connectToDB } from "@/lib/db";
import { UserModel } from "@/lib/models/User";
import { SecurityAlertModel } from "@/lib/models/SecurityAlert";
import { signupSchema } from "@/lib/validations/auth";
import { apiError, apiSuccess } from "@/lib/http";

export async function POST(req: NextRequest) {
  await connectToDB();
  const json = await req.json();
  const parsed = signupSchema.safeParse(json);
  if (!parsed.success) return apiError(parsed.error.message, 400);

  const { fullName, email, password, role, guestExpiryDate } = parsed.data;
  const existing = await UserModel.findOne({ email });
  if (existing) return apiError("User already exists.", 409);

  if (role === "guest" && !guestExpiryDate) {
    return apiError("Guest account must have an expiry date.", 400);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await UserModel.create({
    fullName,
    email,
    passwordHash,
    role,
    guestExpiryDate: role === "guest" ? new Date(guestExpiryDate as string) : null,
  });
  if (role === "guest") {
    await SecurityAlertModel.create({
      title: "Guest account created",
      message: `${fullName} has temporary access until ${new Date(guestExpiryDate as string).toLocaleString()}.`,
      severity: "low",
      userId: user._id,
    });
  }

  return apiSuccess(
    {
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        guestExpiryDate: user.guestExpiryDate,
      },
    },
    201
  );
}
