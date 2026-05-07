import { NextRequest, NextResponse } from "next/server";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ensureCameraBackendReady } = require("../../../../server/cameraBackendManager.cjs") as {
  ensureCameraBackendReady: () => Promise<boolean>;
};

function upstreamUrl() {
  return process.env.CAMERA_STREAM_URL || "http://127.0.0.1:8080/video";
}

export async function GET(req: NextRequest) {
  const ready = await ensureCameraBackendReady();
  if (!ready) {
    return NextResponse.json(
      { success: false, message: "Camera backend is starting. Please retry in a few seconds." },
      { status: 503 }
    );
  }

  const url = upstreamUrl();
  let upstream: Response;
  try {
    upstream = await fetch(url, { cache: "no-store" });
  } catch {
    return NextResponse.json(
      { success: false, message: "Camera stream backend is unreachable." },
      { status: 502 }
    );
  }

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { success: false, message: `Camera stream returned ${upstream.status}.` },
      { status: 502 }
    );
  }

  const headers = new Headers();
  headers.set(
    "Content-Type",
    upstream.headers.get("content-type") || "multipart/x-mixed-replace; boundary=frame"
  );
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  headers.set("Pragma", "no-cache");

  return new NextResponse(upstream.body, { status: 200, headers });
}
