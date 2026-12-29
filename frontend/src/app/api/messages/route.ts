import { NextResponse, type NextRequest } from "next/server";
import { getBackendApiBaseUrl, proxyBackendJson } from "@/lib/server/backend-proxy";

const MAX_BODY_BYTES = 4096;

function getMessagesBaseUrl(): string {
  return getBackendApiBaseUrl("MESSAGES_API_BASE_URL");
}

function isJsonContentType(raw: string): boolean {
  const mime = raw.split(";", 1)[0]?.trim().toLowerCase();
  return mime === "application/json";
}

async function readBodyCapped(
  request: NextRequest,
  maxBytes: number
): Promise<{ body: string } | { tooLarge: true }> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const parsed = Number(contentLength);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      return { tooLarge: true };
    }
  }

  if (!request.body) {
    return { body: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { tooLarge: true };
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body: new TextDecoder().decode(merged) };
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
  const rawContentType = request.headers.get("content-type");
  if (rawContentType !== null && !isJsonContentType(rawContentType)) {
    return NextResponse.json(
      { error: "unsupported content type" },
      { status: 415 }
    );
  }

  const result = await readBodyCapped(request, MAX_BODY_BYTES);
  if ("tooLarge" in result) {
    return NextResponse.json(
      { error: "request body too large" },
      { status: 413 }
    );
  }

  return proxyBackendJson("/messages", {
    baseUrl: getMessagesBaseUrl(),
    init: {
      method: "POST",
      body: result.body,
      headers: {
        "Content-Type": "application/json",
      },
      signal: request.signal,
    },
    unavailableMessage: "message board backend unavailable",
  });
}
