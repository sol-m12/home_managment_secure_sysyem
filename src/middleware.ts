import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED_PREFIXES = ["/dashboard", "/admin", "/camera"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const needsAuth = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );

  if (!needsAuth) return NextResponse.next();

  const authToken = req.cookies.get("auth_token")?.value;
  if (authToken) return NextResponse.next();

  const loginUrl = new URL("/auth", req.url);
  loginUrl.searchParams.set("mode", "login");
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/camera/:path*"],
};
