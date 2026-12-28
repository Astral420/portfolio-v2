import type { NextRequest } from "next/server";
import { getBackendApiBaseUrl, proxyBackendSse } from "@/lib/server/backend-proxy";

export function GET(request: NextRequest) {
  return proxyBackendSse(request, "/messages/stream", {
    baseUrl: getBackendApiBaseUrl("MESSAGES_API_BASE_URL"),
    unavailableMessage: "message board backend unavailable",
  });
}
