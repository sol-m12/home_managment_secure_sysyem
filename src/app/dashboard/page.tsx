import DashboardClient from "@/components/DashboardClient";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { jwtVerify } from "jose";

async function hasValidAuthToken() {
  const authToken = (await cookies()).get("auth_token")?.value;
  if (!authToken) return false;
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET || "change-me-in-env");
    await jwtVerify(authToken, secret);
    return true;
  } catch {
    return false;
  }
}

export default async function DashboardPage() {
  if (!(await hasValidAuthToken())) {
    redirect("/auth?mode=login&next=/dashboard");
  }
  return <DashboardClient />;
}
