import type { NextRequest } from "next/server";
import { proxyMusicJson } from "@/lib/server/music-proxy";

export async function GET(request: NextRequest) {
  const limit = request.nextUrl.searchParams.get("limit");
  const query = limit ? `?limit=${encodeURIComponent(limit)}` : "";
  return proxyMusicJson(`/music/artists${query}`, { signal: request.signal }, request);
}
