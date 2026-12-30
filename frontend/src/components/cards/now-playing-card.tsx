"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Disc3, Music, Volume2, VolumeX } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { SectionLabel } from "@/components/ui/section-label";
import { CoverArt } from "@/components/music/covers";
import { AudioEqBars } from "@/components/music/audio-eq";
import { useNavigationMotion } from "@/components/layout/motion-provider";
import {
  fetchRecentTracks,
  fetchTrackPreview,
  getNowPlayingStreamUrl,
  isSpotifyImageUrl,
  isValidImageUrl,
  type NowPlayingPayload,
  type RecentTrack,
} from "@/lib/api/music-api";
import { isAbortError } from "@/lib/api/http";
import { formatRelativeTime } from "@/lib/utils/time";
import { usePreviewAudio } from "@/lib/hooks/use-preview-audio";
import type { Album } from "@/lib/data/music";
import { useDevState } from "@/lib/state/dev-store";

const HOVER_PREVIEW_DELAY_MS = 220;

type DisplayTrack = {
  id: string;
  title: string;
  artist: string;
  subtitle: string;
  imageUrl: string | null;
  previewUrl: string | null;
  isLive: boolean;
  isPaused: boolean;
  fromApi: boolean;
  customAlbum?: Album;
};

/**
 * Compact square "Listening To" card connected to the live SSE stream
 * (/api/music/now-playing) and recent plays (/api/music/recent).
 * On desktop, hovering plays the track's preview URL with a short intent delay.
 */
export function NowPlayingCard() {
  const dev = useDevState();
  const { isDesktop } = useNavigationMotion();
  const audio = usePreviewAudio();

  const [nowPlaying, setNowPlaying] = useState<NowPlayingPayload | null>(null);
  const [recentTracks, setRecentTracks] = useState<RecentTrack[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const hoveredRef = useRef(false);
  const intentTimerRef = useRef<number | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const activeTrackIdRef = useRef<string | null>(null);
  const activePreviewUrlRef = useRef<string | null>(null);

  const clearPending = useCallback(() => {
    if (intentTimerRef.current !== null) {
      window.clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
      previewAbortRef.current = null;
    }
  }, []);

  // Load recent plays once for fan-out covers & idle fallback.
  useEffect(() => {
    const controller = new AbortController();
    fetchRecentTracks(12, controller.signal)
      .then((tracks) => {
        if (!controller.signal.aborted) {
          setRecentTracks(tracks);
        }
      })
      .catch(() => {
        // Leave empty if backend is offline.
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });

    return () => controller.abort();
  }, []);

  // Subscribe to real-time Spotify Now Playing updates over SSE.
  useEffect(() => {
    const es = new EventSource(getNowPlayingStreamUrl());

    const onNowPlaying = (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as NowPlayingPayload;
        setNowPlaying(data);
        setLoaded(true);
      } catch {
        // Ignore malformed SSE payloads.
      }
    };

    es.addEventListener("now-playing", onNowPlaying as EventListener);
    return () => {
      es.removeEventListener("now-playing", onNowPlaying as EventListener);
      es.close();
    };
  }, []);

  const customLatest = useMemo(
    () => dev.customMusic.find((m) => m.kind === "track") ?? dev.customMusic[0],
    [dev.customMusic]
  );

  const display = useMemo<DisplayTrack | null>(() => {
    if (customLatest) {
      return {
        id: customLatest.id,
        title: customLatest.title,
        artist: customLatest.artist,
        subtitle: `${customLatest.plays} plays`,
        imageUrl: null,
        previewUrl: null,
        isLive: false,
        isPaused: false,
        fromApi: false,
        customAlbum: {
          id: customLatest.id,
          title: customLatest.album,
          artist: customLatest.artist,
          artistId: customLatest.id,
          year: customLatest.year,
          base: customLatest.plays,
          kind: customLatest.artKind,
          palette: customLatest.palette,
          tracks: [customLatest.title],
        },
      };
    }

    if (nowPlaying?.track_id && nowPlaying.name) {
      return {
        id: nowPlaying.track_id,
        title: nowPlaying.name,
        artist: nowPlaying.artist_name || "",
        subtitle:
          nowPlaying.album_name || (nowPlaying.is_playing ? "Now playing" : "Paused"),
        imageUrl: isValidImageUrl(nowPlaying.image_url) ? nowPlaying.image_url : null,
        previewUrl: nowPlaying.preview_url || null,
        isLive: nowPlaying.is_playing,
        isPaused: !nowPlaying.is_playing,
        fromApi: true,
      };
    }

    const latest = recentTracks[0];
    if (latest) {
      return {
        id: latest.track_id,
        title: latest.name,
        artist: latest.artist_name,
        subtitle: formatRelativeTime(latest.played_at),
        imageUrl: isValidImageUrl(latest.image_url) ? latest.image_url : null,
        previewUrl: null,
        isLive: false,
        isPaused: false,
        fromApi: true,
      };
    }

    return null;
  }, [customLatest, nowPlaying, recentTracks]);

  const displayImageUrl = display?.imageUrl ?? null;

  const fanCovers = useMemo(() => {
    const out: { key: string; title: string; artist: string; imageUrl: string }[] = [];
    const seen = new Set<string>();
    if (displayImageUrl) seen.add(displayImageUrl);

    for (const track of recentTracks) {
      if (!isValidImageUrl(track.image_url)) continue;
      if (failedImages[track.image_url]) continue;
      if (seen.has(track.image_url)) continue;
      seen.add(track.image_url);
      out.push({
        key: `${track.track_id}-${track.played_at}`,
        title: track.name,
        artist: track.artist_name,
        imageUrl: track.image_url,
      });
      if (out.length === 4) break;
    }
    return out;
  }, [recentTracks, displayImageUrl, failedImages]);

  const startPreviewForDisplay = useCallback(
    async (track: DisplayTrack) => {
      if (!hoveredRef.current || !track.fromApi) return;

      if (track.previewUrl) {
        if (audio.playingUrl === track.previewUrl && audio.isPlaying) return;
        await audio.play(track.previewUrl);
        return;
      }

      const controller = new AbortController();
      previewAbortRef.current = controller;
      audio.setStatus("loading");

      try {
        const url = await fetchTrackPreview(track.id, controller.signal);
        if (
          controller.signal.aborted ||
          !hoveredRef.current ||
          activeTrackIdRef.current !== track.id
        ) {
          return;
        }
        if (!url) {
          audio.setStatus("unavailable");
          return;
        }
        await audio.play(url);
      } catch (err) {
        if (isAbortError(err)) return;
        if (hoveredRef.current && activeTrackIdRef.current === track.id) {
          audio.setStatus("error");
        }
      } finally {
        if (previewAbortRef.current === controller) {
          previewAbortRef.current = null;
        }
      }
    },
    [audio]
  );

  // Track changes or late SSE preview_url resolution while hovered.
  useEffect(() => {
    const prevTrackId = activeTrackIdRef.current;
    const prevPreviewUrl = activePreviewUrlRef.current;
    const nextTrackId = display?.id ?? null;
    const nextPreviewUrl = display?.previewUrl ?? null;

    activeTrackIdRef.current = nextTrackId;
    activePreviewUrlRef.current = nextPreviewUrl;

    if (!hoveredRef.current || !isDesktop || !display?.fromApi) return;

    const trackChanged = prevTrackId !== nextTrackId;
    const previewArrived = !prevPreviewUrl && Boolean(nextPreviewUrl);

    if (trackChanged) {
      clearPending();
      audio.stop();
      void startPreviewForDisplay(display);
    } else if (previewArrived && nextPreviewUrl) {
      clearPending();
      void audio.play(nextPreviewUrl);
    }
  }, [display, isDesktop, audio, clearPending, startPreviewForDisplay]);

  // Clean up timers & pending fetch on unmount.
  useEffect(() => {
    return () => {
      hoveredRef.current = false;
      clearPending();
    };
  }, [clearPending]);

  const handlePointerEnter = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    if (!isDesktop || e.pointerType !== "mouse") return;
    if (!display?.fromApi) return;

    hoveredRef.current = true;
    setHovered(true);
    clearPending();

    const target = display;
    intentTimerRef.current = window.setTimeout(() => {
      intentTimerRef.current = null;
      if (hoveredRef.current && activeTrackIdRef.current === target.id) {
        void startPreviewForDisplay(target);
      }
    }, HOVER_PREVIEW_DELAY_MS);
  };

  const handlePointerLeave = () => {
    hoveredRef.current = false;
    setHovered(false);
    clearPending();
    audio.stop();
  };

  const markImageFailed = (url: string) => {
    setFailedImages((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  if (!display) {
    return (
      <Link
        href="/music"
        className="bento-card np-card np-card-square rise-in"
        id="now-playing"
        aria-label="No music playing yet. Open the music library."
      >
        <SectionLabel icon={Music}>Listening To</SectionLabel>
        <div className="np-empty-state">
          <Disc3 width={28} height={28} strokeWidth={1.6} aria-hidden="true" />
          <p>{loaded ? "Waiting for music" : "Loading music..."}</p>
        </div>
      </Link>
    );
  }

  const showImg = Boolean(display.imageUrl && !failedImages[display.imageUrl]);
  const recentNames = fanCovers.map((a) => a.title).join(", ");
  const labelText = "Listening To";

  return (
    <Link
      href="/music"
      className="bento-card np-card np-card-square rise-in"
      id="now-playing"
      data-live={display.isLive ? "true" : undefined}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
      aria-label={`${labelText}: ${display.title} by ${display.artist}. ${
        recentNames ? `Recently played: ${recentNames}. ` : ""
      }Open the music library.`}
    >
      <SectionLabel icon={Music}>{labelText}</SectionLabel>

      <div className="np-blur" aria-hidden="true">
        <div className="np-blur-art">
          {showImg && display.imageUrl ? (
            <Image
              src={display.imageUrl}
              alt=""
              fill
              sizes="128px"
              className="np-cover-img"
              decoding="async"
              unoptimized={!isSpotifyImageUrl(display.imageUrl)}
              onError={() => markImageFailed(display.imageUrl!)}
            />
          ) : display.customAlbum ? (
            <CoverArt album={display.customAlbum} />
          ) : null}
        </div>
      </div>

      <div className="np-body">
        <div className="np-stage">
          {fanCovers.map((fan, i) => (
            <div
              className="np-fan"
              data-corner={["bl", "br", "tl", "tr"][i] ?? "bl"}
              key={fan.key}
              title={`${fan.title} - ${fan.artist}`}
            >
              <div className="np-fan-art">
                <Image
                  src={fan.imageUrl}
                  alt=""
                  fill
                  sizes="96px"
                  className="np-cover-img"
                  decoding="async"
                  loading="lazy"
                  unoptimized={!isSpotifyImageUrl(fan.imageUrl)}
                  onError={() => markImageFailed(fan.imageUrl)}
                />
              </div>
            </div>
          ))}
          <div className="np-face">
            {showImg && display.imageUrl ? (
              <Image
                src={display.imageUrl}
                alt=""
                fill
                sizes="(max-width: 767px) 160px, 180px"
                className="np-cover-img"
                decoding="async"
                unoptimized={!isSpotifyImageUrl(display.imageUrl)}
                onError={() => markImageFailed(display.imageUrl!)}
              />
            ) : display.customAlbum ? (
              <CoverArt album={display.customAlbum} />
            ) : (
              <div className="np-cover-fallback">
                <Disc3 width={32} height={32} strokeWidth={1.6} aria-hidden="true" />
              </div>
            )}

            {isDesktop && hovered && display.fromApi && (
              <div className="np-audio-badge" aria-hidden="true">
                {audio.status === "playing" ? (
                  <AudioEqBars playing />
                ) : audio.status === "blocked" ? (
                  <VolumeX width={13} height={13} strokeWidth={2} />
                ) : audio.status === "loading" ? (
                  <Volume2 width={13} height={13} strokeWidth={2} />
                ) : null}
              </div>
            )}
          </div>
        </div>

        <div className="np-info">
          <p className="np-track">{display.title}</p>
          <p className="np-artist">
            {display.artist}
            {display.subtitle ? (
              <span className="np-count"> · {display.subtitle}</span>
            ) : null}
          </p>
        </div>
      </div>
    </Link>
  );
}
