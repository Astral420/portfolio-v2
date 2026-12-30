import type { NextRequest } from "next/server";
import { proxyMusicJson } from "@/lib/server/music-proxy";

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/music/tracks/[trackID]/preview">
) {
  const { trackID } = await ctx.params;
  if (!trackID) {
    return Response.json({ error: "missing trackID" }, { status: 400 });
  }
  return proxyMusicJson(
    `/music/tracks/${encodeURIComponent(trackID)}/preview`,
    { signal: request.signal },
    request
  );
}
