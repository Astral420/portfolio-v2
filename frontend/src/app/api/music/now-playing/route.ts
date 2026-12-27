import type { NextRequest } from "next/server";
import { getMusicApiBaseUrl } from "@/lib/music-proxy";

export async function GET(request: NextRequest) {
  const url = `${getMusicApiBaseUrl()}/music/now-playing`;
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
    if (err instanceof Error && err.name === "AbortError") {
      return new Response(null, { status: 499 });
    }
    return new Response("music backend unavailable", {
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
