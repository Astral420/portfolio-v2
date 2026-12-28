/**
 * Typed client for the portfolio Message Board API
 * (docs/messageboard-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy routes under
 * /api/messages so there are no cross-origin issues with the Go backend.
 */

export const MESSAGES_ENDPOINT = "/api/messages";
export const MESSAGES_STREAM_ENDPOINT = "/api/messages/stream";
export const DEFAULT_MESSAGES_LIMIT = 20;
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

export class MessagesApiError extends Error {
  readonly status: number | null;

  constructor(status: number | null, message: string) {
    super(message);
    this.name = "MessagesApiError";
    this.status = status;
  }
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

  let res: Response;
  try {
    res = await fetch(`${MESSAGES_ENDPOINT}?${params.toString()}`, {
      signal: options?.signal,
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    throw new MessagesApiError(null, "Could not reach the message board.");
  }

  if (!res.ok) {
    const msg = await readErrorMessage(res, "Failed to load messages.");
    throw new MessagesApiError(res.status, msg);
  }

  const data = (await res.json()) as Partial<MessageListResponse>;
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

  let res: Response;
  try {
    res = await fetch(MESSAGES_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    throw new MessagesApiError(null, "Could not reach the message board.");
  }

  if (!res.ok) {
    const msg = await readErrorMessage(res, "Failed to send message.");
    throw new MessagesApiError(res.status, msg);
  }

  return (await res.json()) as BoardMessage;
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
  const mins = Math.max(0, Math.floor((nowMs - ms) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
