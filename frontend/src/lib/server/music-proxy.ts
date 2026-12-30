import { getBackendApiBaseUrl, proxyBackendJson } from "@/lib/server/backend-proxy";

export function getMusicApiBaseUrl(): string {
  return getBackendApiBaseUrl("MUSIC_API_BASE_URL");
}

export async function proxyMusicJson(
  upstreamPath: string,
  init?: RequestInit,
  request?: Request
): Promise<Response> {
  return proxyBackendJson(upstreamPath, {
    baseUrlEnvKey: "MUSIC_API_BASE_URL",
    init,
    request,
    unavailableMessage: "music backend unavailable",
  });
}
