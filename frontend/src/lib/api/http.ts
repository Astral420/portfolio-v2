export const HTTP_STATUS_LABELS: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  408: "Request Timeout",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

export function httpStatusLabel(
  status: number | null,
  fallback?: string
): string {
  if (status && HTTP_STATUS_LABELS[status]) {
    return HTTP_STATUS_LABELS[status];
  }
  if (fallback && fallback.trim()) return fallback.trim();
  if (status && status >= 500) return "Server Error";
  if (status && status >= 400) return "Request Error";
  return "Connection Lost";
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") return true;
  return (
    typeof DOMException !== "undefined" &&
    err instanceof DOMException &&
    err.name === "AbortError"
  );
}

export class ApiError extends Error {
  readonly status: number | null;
  readonly statusLabel: string;

  constructor(
    status: number | null,
    statusText?: string,
    message?: string,
    name = "ApiError"
  ) {
    const label = httpStatusLabel(status, statusText);
    super(message || (status ? `HTTP ${status} ${label}` : label));
    this.name = name;
    this.status = status;
    this.statusLabel = label;
  }
}

export type FetchJsonOptions = RequestInit & {
  networkErrorMessage?: string;
  makeError?: (
    status: number | null,
    statusText: string,
    res: Response | null
  ) => Error | Promise<Error>;
};

export async function fetchJson<T>(
  url: string,
  options: FetchJsonOptions = {}
): Promise<T> {
  const {
    networkErrorMessage = "Could not reach the backend.",
    makeError,
    ...init
  } = options;

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    if (makeError) {
      throw await makeError(null, "Connection Lost", null);
    }
    throw new ApiError(null, "Connection Lost", networkErrorMessage);
  }

  if (!res.ok) {
    if (makeError) {
      throw await makeError(res.status, res.statusText, res);
    }
    throw new ApiError(res.status, res.statusText);
  }

  return (await res.json()) as T;
}
