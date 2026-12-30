/**
 * Typed client for the portfolio music API (docs/music-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy routes under
 * /api/music/* so there are no cross-origin issues with the Go backend.
 */

import { ApiError, fetchJson } from "@/lib/api/http";

export const NOW_PLAYING_STREAM_ENDPOINT = "/api/music/now-playing";

export function getNowPlayingStreamUrl(): string {
  const base = process.env.NEXT_PUBLIC_SSE_BASE_URL?.trim();
  if (base) {
    return `${base.replace(/\/+$/, "")}/music/now-playing`;
  }
  return NOW_PLAYING_STREAM_ENDPOINT;
}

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

export class MusicApiError extends ApiError {
  constructor(status: number | null, statusText?: string, message?: string) {
    super(status, statusText, message, "MusicApiError");
  }
}

async function fetchMusicJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return fetchJson<T>(url, {
    signal,
    cache: "no-store",
    makeError: (status, statusText) =>
      status === null
        ? new MusicApiError(
            null,
            "Connection Lost",
            "Could not reach the music backend."
          )
        : new MusicApiError(status, statusText),
  });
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

export function isValidImageUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://") || url.startsWith("/");
}

export function isSpotifyImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "i.scdn.co" && parsed.pathname.startsWith("/image/");
  } catch {
    return false;
  }
}
