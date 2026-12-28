import type { NextRequest } from "next/server";
import { proxyBackendSse } from "@/lib/server/backend-proxy";
import { getMusicApiBaseUrl } from "@/lib/server/music-proxy";

export function GET(request: NextRequest) {
  return proxyBackendSse(request, "/music/now-playing", {
    baseUrl: getMusicApiBaseUrl(),
    unavailableMessage: "music backend unavailable",
  });
}
