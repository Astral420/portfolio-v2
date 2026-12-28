import type { NextRequest } from "next/server";

const DEFAULT_API_BASE_URL = "http://127.0.0.1:8080";

function getBackendApiBaseUrl(): string {
  const raw =
    process.env.GITHUB_API_BASE_URL ||
    process.env.MUSIC_API_BASE_URL ||
    DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, "");
}

export async function GET(request: NextRequest) {
  const url = `${getBackendApiBaseUrl()}/contributions`;

  try {
    const res = await fetch(url, {
      signal: request.signal,
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });

    const contentType = res.headers.get("content-type") || "application/json";
    const cacheControl =
      res.headers.get("cache-control") ||
      (res.ok ? "public, max-age=600, stale-while-revalidate=3600" : "no-store");
    const body = await res.text();

    return new Response(body, {
      status: res.status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      { error: "github backend unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
