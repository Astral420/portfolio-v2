import { isAbortError } from "@/lib/api/http";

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
    if (isAbortError(err)) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      { error: unavailableMessage },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}

type ProxySseOptions = {
  baseUrl?: string;
  unavailableMessage?: string;
};

export async function proxyBackendSse(
  request: Request,
  upstreamPath: string,
  options: ProxySseOptions = {}
): Promise<Response> {
  const {
    baseUrl = getBackendApiBaseUrl(),
    unavailableMessage = "backend unavailable",
  } = options;

  const url = `${baseUrl}${upstreamPath}`;
  const upstreamController = new AbortController();

  const onClientAbort = () => {
    upstreamController.abort();
  };
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      cache: "no-store",
      headers: {
        Accept: "text/event-stream",
      },
      signal: upstreamController.signal,
    });
  } catch (err) {
    request.signal.removeEventListener("abort", onClientAbort);
    if (isAbortError(err)) {
      return new Response(null, { status: 499 });
    }
    return new Response(unavailableMessage, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (!upstream.ok || !upstream.body) {
    request.signal.removeEventListener("abort", onClientAbort);
    return new Response(null, {
      status: upstream.status || 502,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const reader = upstream.body.getReader();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const closeQuietly = () => {
        if (closed) return;
        closed = true;
        request.signal.removeEventListener("abort", onClientAbort);
        try {
          controller.close();
        } catch {
          // Stream already closed or errored by client disconnect.
        }
      };

      const abortStream = () => {
        void reader.cancel().catch(() => {});
        closeQuietly();
      };

      request.signal.addEventListener("abort", abortStream, { once: true });

      try {
        while (!closed) {
          const { done, value } = await reader.read();
          if (done || closed) break;
          controller.enqueue(value);
        }
      } catch {
        // Ignore abort / disconnect errors cleanly so Next.js does not log "failed to pipe response".
      } finally {
        request.signal.removeEventListener("abort", abortStream);
        closeQuietly();
      }
    },
    cancel() {
      upstreamController.abort();
      void reader.cancel().catch(() => {});
      request.signal.removeEventListener("abort", onClientAbort);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
