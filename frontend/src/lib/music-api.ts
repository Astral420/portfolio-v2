/**
 * Typed client for the portfolio music API (docs/music-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy routes under
 * /api/music/* so there are no cross-origin issues with the Go backend.
 */

export type NowPlayingPayload = {
  is_playing: boolean;
  track_id?: string;
  name?: string;
  artist_name?: string;
  album_name?: string;
  image_url?: string;
  spotify_url?: string;
  preview_url?: string;
  progress_ms?: number;
  duration_ms?: number;
};

export type RecentTrack = {
  played_at: number;
  track_id: string;
  name: string;
  artist_name: string;
  spotify_url: string;
  image_url: string | null;
};

export type RecentAlbum = {
  album_id: string;
  name: string;
  artist_name: string;
  spotify_url: string | null;
  image_url: string | null;
  preview_track_id: string;
  last_played_at: number;
};

export type RecentArtist = {
  artist_id: string;
  name: string;
  spotify_url: string;
  image_url: string | null;
  preview_track_id: string;
  last_played_at: number;
};

export type TrackPreview = {
  track_id: string;
  preview_url: string | null;
  expires_at: number;
};

const HTTP_STATUS_LABELS: Record<number, string> = {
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

export function httpStatusLabel(status: number | null, fallback?: string): string {
  if (status && HTTP_STATUS_LABELS[status]) {
    return HTTP_STATUS_LABELS[status];
  }
  if (fallback && fallback.trim()) return fallback.trim();
  if (status && status >= 500) return "Server Error";
  if (status && status >= 400) return "Request Error";
  return "Connection Lost";
}

export class MusicApiError extends Error {
  readonly status: number | null;
  readonly statusLabel: string;

  constructor(status: number | null, statusText?: string, message?: string) {
    const label = httpStatusLabel(status, statusText);
    super(message || (status ? `HTTP ${status} ${label}` : label));
    this.name = "MusicApiError";
    this.status = status;
    this.statusLabel = label;
  }
}

async function fetchMusicJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { signal, cache: "no-store" });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    throw new MusicApiError(null, "Connection Lost", "Could not reach the music backend.");
  }

  if (!res.ok) {
    throw new MusicApiError(res.status, res.statusText);
  }
  return (await res.json()) as T;
}

type CachedPreview = {
  url: string | null;
  expiresAt: number;
};

const previewCache = new Map<string, CachedPreview>();

export function getCachedPreview(trackId: string): { hit: boolean; url: string | null } {
  const entry = previewCache.get(trackId);
  if (!entry) return { hit: false, url: null };
  const nowSec = Math.floor(Date.now() / 1000);
  if (entry.expiresAt > 0 && entry.expiresAt <= nowSec) {
    previewCache.delete(trackId);
    return { hit: false, url: null };
  }
  return { hit: true, url: entry.url };
}

export async function fetchRecentTracks(
  limit = 24,
  signal?: AbortSignal
): Promise<RecentTrack[]> {
  const data = await fetchMusicJson<unknown>(
    `/api/music/recent?limit=${encodeURIComponent(limit)}`,
    signal
  );
  return Array.isArray(data) ? (data as RecentTrack[]) : [];
}

export async function fetchRecentAlbums(
  limit = 20,
  signal?: AbortSignal
): Promise<RecentAlbum[]> {
  const data = await fetchMusicJson<unknown>(
    `/api/music/albums?limit=${encodeURIComponent(limit)}`,
    signal
  );
  return Array.isArray(data) ? (data as RecentAlbum[]) : [];
}

export async function fetchRecentArtists(
  limit = 20,
  signal?: AbortSignal
): Promise<RecentArtist[]> {
  const data = await fetchMusicJson<unknown>(
    `/api/music/artists?limit=${encodeURIComponent(limit)}`,
    signal
  );
  return Array.isArray(data) ? (data as RecentArtist[]) : [];
}

export async function fetchTrackPreview(
  trackId: string,
  signal?: AbortSignal
): Promise<string | null> {
  const cached = getCachedPreview(trackId);
  if (cached.hit) return cached.url;

  const res = await fetch(
    `/api/music/tracks/${encodeURIComponent(trackId)}/preview`,
    {
      signal,
      cache: "no-store",
    }
  );
  if (res.status === 404) {
    previewCache.set(trackId, {
      url: null,
      expiresAt: Math.floor(Date.now() / 1000) + 300,
    });
    return null;
  }
  if (!res.ok) {
    throw new Error(`Failed to load track preview (${res.status})`);
  }

  const data = (await res.json()) as TrackPreview;
  const url = data.preview_url || null;
  const expiresAt =
    typeof data.expires_at === "number" && data.expires_at > 0
      ? data.expires_at
      : Math.floor(Date.now() / 1000) + 3600;

  previewCache.set(trackId, { url, expiresAt });
  return url;
}

export function formatRelativeTime(unixSeconds: number, nowMs = Date.now()): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "";
  const diffSec = Math.max(0, Math.floor(nowMs / 1000 - unixSeconds));

  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export function isValidImageUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://") || url.startsWith("/");
}
