import { NextRequest } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { apiError, apiSuccess } from "@/lib/http";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ensureCameraBackendReady } = require("../../../../server/cameraBackendManager.cjs") as {
  ensureCameraBackendReady: () => Promise<boolean>;
};

function upstreamUrl() {
  return process.env.CAMERA_STATUS_URL || "http://127.0.0.1:8080/status";
}

export async function GET(req: NextRequest) {
  const user = await getRequestUser(req);
  if (!user) return apiError("Unauthorized", 401);
  const ready = await ensureCameraBackendReady();
  if (!ready) return apiError("Camera backend is starting. Please retry in a few seconds.", 503);

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl(), { cache: "no-store" });
  } catch {
    return apiError("Camera status backend is unreachable.", 502);
  }

  if (!upstream.ok) {
    return apiError(`Camera status returned ${upstream.status}.`, 502);
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return apiError("Camera status returned invalid JSON.", 502);
  }

  return apiSuccess({ status: payload });
}
