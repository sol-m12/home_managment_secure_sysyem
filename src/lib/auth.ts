import { SignJWT, jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { ControlKey, UserRole } from "@/lib/constants";

const JWT_SECRET = process.env.JWT_SECRET || "change-me-in-env";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
const encodedSecret = new TextEncoder().encode(JWT_SECRET);

export type AuthTokenPayload = {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  guestExpiryDate?: string | null;
  allowedControls?: ControlKey[];
};

export async function signAuthToken(payload: AuthTokenPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRES_IN)
    .sign(encodedSecret);
}

export async function verifyAuthToken(token: string) {
  const { payload } = await jwtVerify(token, encodedSecret);
  return payload as unknown as AuthTokenPayload;
}

export async function getRequestUser(req: NextRequest) {
  const cookieToken = req.cookies.get("auth_token")?.value;
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;
  const token = cookieToken || bearerToken;

  if (!token) return null;

  try {
    return await verifyAuthToken(token);
  } catch {
    return null;
  }
}
