import type { NextRequest } from "next/server";
import { getBackendApiBaseUrl, proxyBackendJson } from "@/lib/server/backend-proxy";

export async function GET(request: NextRequest) {
  return proxyBackendJson("/contributions", {
    baseUrl: getBackendApiBaseUrl("GITHUB_API_BASE_URL"),
    init: { signal: request.signal },
    unavailableMessage: "github backend unavailable",
    preserveCacheControl: true,
    defaultCacheControl: "public, max-age=600, stale-while-revalidate=3600",
  });
}
