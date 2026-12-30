import type { NextRequest } from "next/server";
import { proxyBackendJson } from "@/lib/server/backend-proxy";

export async function GET(request: NextRequest) {
  return proxyBackendJson("/contributions", {
    baseUrlEnvKey: "GITHUB_API_BASE_URL",
    init: { signal: request.signal },
    request,
    unavailableMessage: "github backend unavailable",
    preserveCacheControl: true,
    defaultCacheControl: "public, max-age=600, stale-while-revalidate=3600",
  });
}
