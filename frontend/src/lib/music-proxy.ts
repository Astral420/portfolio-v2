const DEFAULT_API_BASE_URL = "http://127.0.0.1:8080";

export function getMusicApiBaseUrl(): string {
  const raw = process.env.MUSIC_API_BASE_URL || DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, "");
}

export async function proxyMusicJson(
  upstreamPath: string,
  init?: RequestInit
): Promise<Response> {
  const url = `${getMusicApiBaseUrl()}${upstreamPath}`;

  try {
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
    });

    const contentType = res.headers.get("content-type") || "application/json";
    const body = await res.text();

    return new Response(body, {
      status: res.status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      { error: "music backend unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
