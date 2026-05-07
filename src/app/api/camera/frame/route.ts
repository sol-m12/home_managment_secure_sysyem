import { NextRequest, NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";

function upstreamUrl() {
  return process.env.CAMERA_FRAME_URL || "http://127.0.0.1:8080/frame";
}

export async function GET(req: NextRequest) {
  const user = await getRequestUser(req);
  if (!user) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl(), { cache: "no-store" });
  } catch {
    return NextResponse.json(
      { success: false, message: "Camera frame backend is unreachable." },
      { status: 502 }
    );
  }

  if (!upstream.ok) {
    return NextResponse.json(
      { success: false, message: `Camera frame returned ${upstream.status}.` },
      { status: 502 }
    );
  }

  const bytes = await upstream.arrayBuffer();
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
    },
  });
}
