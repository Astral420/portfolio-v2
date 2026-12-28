import type { NextRequest } from "next/server";
import { getBackendApiBaseUrl, proxyBackendJson } from "@/lib/server/backend-proxy";

function getMessagesBaseUrl(): string {
  return getBackendApiBaseUrl("MESSAGES_API_BASE_URL");
}

export async function GET(request: NextRequest) {
  const params = new URLSearchParams();
  const limit = request.nextUrl.searchParams.get("limit");
  const before = request.nextUrl.searchParams.get("before");

  if (limit) params.set("limit", limit);
  if (before) params.set("before", before);

  const query = params.toString();
  return proxyBackendJson(`/messages${query ? `?${query}` : ""}`, {
    baseUrl: getMessagesBaseUrl(),
    init: { signal: request.signal },
    unavailableMessage: "message board backend unavailable",
  });
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "application/json";
  const body = await request.text();

  return proxyBackendJson("/messages", {
    baseUrl: getMessagesBaseUrl(),
    init: {
      method: "POST",
      body,
      headers: {
        "Content-Type": contentType,
      },
      signal: request.signal,
    },
    unavailableMessage: "message board backend unavailable",
  });
}
