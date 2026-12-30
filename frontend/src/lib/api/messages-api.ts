/**
 * Typed client for the portfolio Message Board API
 * (docs/messageboard-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy routes under
 * /api/messages so there are no cross-origin issues with the Go backend.
 */

import { ApiError, fetchJson } from "@/lib/api/http";
import { formatRelativeTimeMs } from "@/lib/utils/time";

export const MESSAGES_ENDPOINT = "/api/messages";
export const MESSAGES_STREAM_ENDPOINT = "/api/messages/stream";
export const DEFAULT_MESSAGES_LIMIT = 20;

export function getMessagesStreamUrl(): string {
  const base = process.env.NEXT_PUBLIC_SSE_BASE_URL?.trim();
  if (base) {
    return `${base.replace(/\/+$/, "")}/messages/stream`;
  }
  return MESSAGES_STREAM_ENDPOINT;
}
export const MAX_NAME_LENGTH = 30;
export const MAX_MESSAGE_LENGTH = 255;

export type BoardMessage = {
  message_id: number;
  name: string | null;
  message_body: string;
  created_at: string;
};

export type MessageListResponse = {
  messages: BoardMessage[];
  next_before: number | null;
};

export type CreateMessageRequest = {
  name?: string | null;
  message_body: string;
};

export class MessagesApiError extends ApiError {
  readonly retryAfterSec: number | null;

  constructor(
    status: number | null,
    message: string,
    retryAfterSec: number | null = null
  ) {
    super(status, undefined, message, "MessagesApiError");
    this.retryAfterSec = retryAfterSec;
  }
}

function parseRetryAfterSec(res: Response | null): number | null {
  const raw = res?.headers.get("Retry-After")?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function countRunes(value: string): number {
  return Array.from(value).length;
}

export function sliceRunes(value: string, count: number): string {
  return Array.from(value).slice(0, count).join("");
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data.error === "string" && data.error.trim()) {
      return data.error.trim();
    }
  } catch {
    // Non-JSON error response; use fallback.
  }
  return fallback;
}

export async function fetchMessages(options?: {
  limit?: number;
  before?: number | null;
  signal?: AbortSignal;
}): Promise<MessageListResponse> {
  const params = new URLSearchParams();
  params.set("limit", String(options?.limit ?? DEFAULT_MESSAGES_LIMIT));
  if (typeof options?.before === "number" && options.before > 0) {
    params.set("before", String(options.before));
  }

  const data = await fetchJson<Partial<MessageListResponse>>(
    `${MESSAGES_ENDPOINT}?${params.toString()}`,
    {
      signal: options?.signal,
      cache: "no-store",
      makeError: async (status, _statusText, res) =>
        new MessagesApiError(
          status,
          res
            ? await readErrorMessage(res, "Failed to load messages.")
            : "Could not reach the message board."
        ),
    }
  );

  return {
    messages: Array.isArray(data.messages) ? data.messages : [],
    next_before:
      typeof data.next_before === "number" ? data.next_before : null,
  };
}

export async function postMessage(
  payload: CreateMessageRequest,
  signal?: AbortSignal
): Promise<BoardMessage> {
  const body: CreateMessageRequest = {
    message_body: payload.message_body,
  };
  if (payload.name !== undefined) {
    body.name = payload.name;
  }

  return fetchJson<BoardMessage>(MESSAGES_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
    makeError: async (status, _statusText, res) =>
      new MessagesApiError(
        status,
        res
          ? await readErrorMessage(res, "Failed to send message.")
          : "Could not reach the message board.",
        status === 429 ? parseRetryAfterSec(res) : null
      ),
  });
}

/**
 * Parses SQLite UTC datetime strings ("YYYY-MM-DD HH:MM:SS") or ISO strings
 * into a UTC timestamp in milliseconds.
 */
export function parseMessageTimestamp(createdAt: string): number | null {
  if (!createdAt) return null;
  const trimmed = createdAt.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

export function formatMessageTime(createdAt: string, nowMs = Date.now()): string {
  const ms = parseMessageTimestamp(createdAt);
  if (ms === null) return "";
  return formatRelativeTimeMs(ms, {
    nowMs,
    justNowLabel: "just now",
    useYesterday: false,
    olderFormat: "shortDate",
  });
}
