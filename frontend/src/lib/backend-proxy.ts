const DEFAULT_API_BASE_URL = "http://127.0.0.1:8080";

export function getBackendApiBaseUrl(overrideEnvKey?: string): string {
  const override = overrideEnvKey ? process.env[overrideEnvKey] : undefined;
  const raw =
    override ||
    process.env.API_BASE_URL ||
    process.env.MUSIC_API_BASE_URL ||
    DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, "");
}

type ProxyJsonOptions = {
  baseUrl?: string;
  init?: RequestInit;
  unavailableMessage?: string;
  preserveCacheControl?: boolean;
  defaultCacheControl?: string;
};

export async function proxyBackendJson(
  upstreamPath: string,
  options: ProxyJsonOptions = {}
): Promise<Response> {
  const {
    baseUrl = getBackendApiBaseUrl(),
    init,
    unavailableMessage = "backend unavailable",
    preserveCacheControl = false,
    defaultCacheControl = "no-store",
  } = options;

  const url = `${baseUrl}${upstreamPath}`;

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
    const cacheControl = preserveCacheControl
      ? res.headers.get("cache-control") ||
        (res.ok ? defaultCacheControl : "no-store")
      : defaultCacheControl;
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
      { error: unavailableMessage },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
