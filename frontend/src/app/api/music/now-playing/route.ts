import type { NextRequest } from "next/server";
import { proxyBackendSse } from "@/lib/server/backend-proxy";

export function GET(request: NextRequest) {
  return proxyBackendSse(request, "/music/now-playing", {
    baseUrlEnvKey: "MUSIC_API_BASE_URL",
    unavailableMessage: "music backend unavailable",
  });
}
