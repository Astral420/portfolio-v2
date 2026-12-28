import { getBackendApiBaseUrl, proxyBackendJson } from "@/lib/server/backend-proxy";

export function getMusicApiBaseUrl(): string {
  return getBackendApiBaseUrl("MUSIC_API_BASE_URL");
}

export async function proxyMusicJson(
  upstreamPath: string,
  init?: RequestInit
): Promise<Response> {
  return proxyBackendJson(upstreamPath, {
    baseUrl: getMusicApiBaseUrl(),
    init,
    unavailableMessage: "music backend unavailable",
  });
}
