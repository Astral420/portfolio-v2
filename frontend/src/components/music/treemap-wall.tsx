"use client";

/**
 * The /music listening wall populated with live data from the Go backend:
 *   - GET /api/music/recent?limit=24
 *   - GET /api/music/artists?limit=20
 *   - GET /api/music/albums?limit=20
 *   - GET /api/music/tracks/{trackID}/preview (lazy, cached, hover-intent debounced)
 *
 * Desktop Recently Played behavior:
 *   - Immediate 60fps Framer Motion hover highlight / pop-in (reduced-motion safe).
 *   - 450ms hover-intent dwell before blurring the whole page, revealing the
 *     centered 1:1 square spotlight card, fetching the preview, and playing it.
 *   - Sweeping rapidly across songs cancels timers so the backend is not hit
 *     and audio does not flicker or overlap.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import Image from "next/image";
import {
  ArrowUpRight,
  Disc3,
  LoaderCircle,
  Pause,
  Play,
  X,
} from "lucide-react";
import { squarify, type TileRect } from "@/components/music/treemap";
import { ArtistArt, CoverArt } from "@/components/music/covers";
import { DizzyFaceIcon } from "@/components/ui/dizzy-icon";
import { useNavigationMotion } from "@/components/layout/motion-provider";
import {
  MusicApiError,
  fetchRecentAlbums,
  fetchRecentArtists,
  fetchRecentTracks,
  fetchTrackPreview,
  isSpotifyImageUrl,
  isValidImageUrl,
  type RecentAlbum,
  type RecentArtist,
  type RecentTrack,
} from "@/lib/api/music-api";
import { isAbortError } from "@/lib/api/http";
import { formatRelativeTime } from "@/lib/utils/time";
import { useAutoRetry } from "@/lib/hooks/use-auto-retry";
import { usePreviewAudio } from "@/lib/hooks/use-preview-audio";
import type { Album, Artist } from "@/lib/data/music";
import { useDevState } from "@/lib/state/dev-store";
import { NAV_SETTLED_EVENT } from "@/lib/utils/motion";

type Mode = "artists" | "tracks" | "albums";

const MODES: { key: Mode; label: string }[] = [
  { key: "tracks", label: "Recently Played" },
  { key: "artists", label: "Artists" },
  { key: "albums", label: "Albums" },
];

const MIN_COLLAGE_ITEMS = 10;
const MAX_TILT = 10;
/** Dwell time required on a Recently Played tile before blur + preview request fires. */
const PREVIEW_INTENT_MS = 450;

type LoadErrorState = {
  status: number | null;
  label: string;
  message: string;
};

function toLoadError(err: unknown): LoadErrorState {
  if (err instanceof MusicApiError) {
    return {
      status: err.status,
      label: err.statusLabel,
      message: "Unable to communicate with the music backend.",
    };
  }
  return {
    status: 503,
    label: "Service Unavailable",
    message: "Unable to communicate with the music backend.",
  };
}

const HOVER_POP_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 28,
  mass: 0.65,
};

const SPOTLIGHT_SPRING = {
  type: "spring" as const,
  stiffness: 360,
  damping: 30,
  mass: 0.8,
};

type WallNode = {
  key: string;
  rank: number;
  title: string;
  sub: string;
  meta: string;
  weight: number;
  imageUrl: string | null;
  art: ReactNode;
  modalSub: string;
  previewTrackId: string | null;
  spotifyUrl: string;
  kind: Mode;
};

type HoleRect = { x: number; y: number; w: number; h: number };

function clamp(min: number, v: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function resetTileTilt(el: HTMLDivElement) {
  el.style.setProperty("--rx", "0deg");
  el.style.setProperty("--ry", "0deg");
  el.style.setProperty("--gx", "50%");
  el.style.setProperty("--gy", "50%");
}

function sameHole(a: HoleRect | null, b: HoleRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** Gentle recency-weighted area so top tiles feel larger without crushing older ones. */
function recencyWeight(index: number): number {
  return Math.max(260, Math.round(1000 * Math.pow(0.955, index)));
}

/** Splits the wall around floating top/bottom chrome and packs weighted rects via squarify. */
function layoutWallRects(
  weights: number[],
  box: { w: number; h: number },
  topHole: HoleRect | null,
  bottomHole: HoleRect | null
): TileRect[] {
  const n = weights.length;
  if (n === 0) return [];

  const topY = topHole ? topHole.y + topHole.h : 0;
  const bottomY = bottomHole ? bottomHole.y : box.h;
  const centerH = Math.max(0, bottomY - topY);

  const regions: TileRect[] = [];

  const hasTopSides = Boolean(topHole && topHole.w < box.w);
  const hasBottomSides = Boolean(bottomHole && bottomHole.w < box.w);

  if (hasTopSides && topHole) {
    const leftW =
      hasBottomSides && bottomHole ? Math.min(topHole.x, bottomHole.x) : topHole.x;
    const rightEdge =
      hasBottomSides && bottomHole
        ? Math.max(topHole.x + topHole.w, bottomHole.x + bottomHole.w)
        : topHole.x + topHole.w;
    const rightW = box.w - rightEdge;

    if (leftW >= 96) regions.push({ x: 0, y: 0, w: leftW, h: box.h });
    if (rightW >= 96) regions.push({ x: rightEdge, y: 0, w: rightW, h: box.h });
    if (centerH >= 72) {
      regions.push({
        x: leftW,
        y: topY,
        w: Math.max(0, rightEdge - leftW),
        h: centerH,
      });
    }
  } else if (centerH >= 72) {
    regions.push({ x: 0, y: topY, w: box.w, h: centerH });
  }

  if (regions.length === 0) regions.push({ x: 0, y: 0, w: box.w, h: box.h });

  const areas = regions.map((r) => r.w * r.h);
  const total = areas.reduce((a, b) => a + b, 0);
  const counts = areas.map((a) => Math.max(1, Math.round((a / total) * n)));
  let drift = n - counts.reduce((a, b) => a + b, 0);
  const byArea = areas.map((a, i) => ({ a, i })).sort((p, q) => q.a - p.a);
  let k = 0;
  while (drift !== 0 && k < n * 2) {
    const i = byArea[k % byArea.length].i;
    if (drift > 0) {
      counts[i] += 1;
      drift -= 1;
    } else if (counts[i] > 1) {
      counts[i] -= 1;
      drift += 1;
    }
    k += 1;
  }

  const out: TileRect[] = [];
  let start = 0;
  regions.forEach((r, ri) => {
    const chunk = weights.slice(start, start + counts[ri]);
    if (chunk.length === 0) return;
    start += chunk.length;
    const rects = squarify(chunk, r.w, r.h, 6);
    for (const rect of rects) {
      out.push({
        x: rect.x + r.x,
        y: rect.y + r.y,
        w: rect.w,
        h: rect.h,
      });
    }
  });
  return out;
}

function FallbackCover({ label }: { label: string }) {
  const initials = label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="fm-cover-fallback" aria-hidden="true">
      {initials ? (
        <span className="fm-cover-initials">{initials}</span>
      ) : (
        <Disc3 width={32} height={32} strokeWidth={1.6} />
      )}
    </div>
  );
}

export function TreemapWall() {
  const { animationsEnabled, isDesktop } = useNavigationMotion();
  const audio = usePreviewAudio();
  const dev = useDevState();

  const [mode, setMode] = useState<Mode>("tracks");
  const [selected, setSelected] = useState<WallNode | null>(null);
  const [focused, setFocused] = useState<WallNode | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [topHole, setTopHole] = useState<HoleRect | null>(null);
  const [bottomHole, setBottomHole] = useState<HoleRect | null>(null);

  const [tracks, setTracks] = useState<RecentTrack[]>([]);
  const [albums, setAlbums] = useState<RecentAlbum[]>([]);
  const [artists, setArtists] = useState<RecentArtist[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadErrorState | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [modalPreviewUrl, setModalPreviewUrl] = useState<string | null>(null);
  const [modalPreviewLoading, setModalPreviewLoading] = useState(false);

  const wallRef = useRef<HTMLDivElement>(null);
  const intentTimerRef = useRef<number | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const activeHoverKeyRef = useRef<string | null>(null);
  const focusedKeyRef = useRef<string | null>(null);
  const modalPreviewAbortRef = useRef<AbortController | null>(null);

  const clearHoverIntent = useCallback(() => {
    if (intentTimerRef.current !== null) {
      window.clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
      previewAbortRef.current = null;
    }
  }, []);

  const dismissSpotlight = useCallback(() => {
    activeHoverKeyRef.current = null;
    focusedKeyRef.current = null;
    setHoveredKey(null);
    setFocused(null);
    clearHoverIntent();
    audio.stop();
  }, [audio, clearHoverIntent]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      fetchRecentTracks(24, controller.signal),
      fetchRecentAlbums(20, controller.signal),
      fetchRecentArtists(20, controller.signal),
    ])
      .then(([recentRes, albumRes, artistRes]) => {
        if (controller.signal.aborted) return;

        let firstErr: unknown = null;
        if (recentRes.status === "fulfilled") setTracks(recentRes.value);
        else if (!isAbortError(recentRes.reason)) firstErr ??= recentRes.reason;

        if (albumRes.status === "fulfilled") setAlbums(albumRes.value);
        else if (!isAbortError(albumRes.reason)) firstErr ??= albumRes.reason;

        if (artistRes.status === "fulfilled") setArtists(artistRes.value);
        else if (!isAbortError(artistRes.reason)) firstErr ??= artistRes.reason;

        setLoadError(firstErr ? toLoadError(firstErr) : null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retryAttempt]);

  // Automatically retry silently every 30 seconds after a failed attempt.
  const triggerRetry = useCallback(() => {
    setLoading(true);
    setRetryAttempt((n) => n + 1);
  }, []);
  useAutoRetry(Boolean(loadError) && !loading, triggerRetry);

  // Measure the wall, the floating top nav bar, and the floating bottom dock.
  useEffect(() => {
    const el = wallRef.current;
    if (!el) return;

    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return;
      const nextBox = { w: Math.round(r.width), h: Math.round(r.height) };
      setBox((prev) =>
        prev && prev.w === nextBox.w && prev.h === nextBox.h ? prev : nextBox
      );

      const pad = 10;

      const nav = document.querySelector(".nav-pill");
      if (!nav) {
        setTopHole(null);
      } else {
        const n = nav.getBoundingClientRect();
        const hx = Math.max(0, n.left - r.left - pad);
        const hw = Math.min(nextBox.w - hx, n.width + pad * 2);
        const hh = Math.max(0, n.bottom - r.top + pad);
        const sideL = hx;
        const sideR = nextBox.w - (hx + hw);
        const nextTop: HoleRect =
          sideL < 88 || sideR < 88
            ? { x: 0, y: 0, w: nextBox.w, h: Math.ceil(hh) }
            : { x: Math.round(hx), y: 0, w: Math.round(hw), h: Math.ceil(hh) };
        setTopHole((prev) => (sameHole(prev, nextTop) ? prev : nextTop));
      }

      const dock = document.querySelector(".fm-dock");
      if (!dock) {
        setBottomHole(null);
      } else {
        const d = dock.getBoundingClientRect();
        const dx = Math.max(0, d.left - r.left - pad);
        const dw = Math.min(nextBox.w - dx, d.width + pad * 2);
        const dy = Math.max(0, d.top - r.top - pad);
        const dh = Math.max(0, nextBox.h - dy);
        const sideL = dx;
        const sideR = nextBox.w - (dx + dw);
        const nextBottom: HoleRect =
          sideL < 88 || sideR < 88
            ? { x: 0, y: Math.floor(dy), w: nextBox.w, h: Math.ceil(dh) }
            : { x: Math.round(dx), y: Math.floor(dy), w: Math.round(dw), h: Math.ceil(dh) };
        setBottomHole((prev) => (sameHole(prev, nextBottom) ? prev : nextBottom));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    window.addEventListener(NAV_SETTLED_EVENT, measure);
    document.addEventListener("fullscreenchange", measure);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener(NAV_SETTLED_EVENT, measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, []);

  const closeModal = useCallback(() => {
    modalPreviewAbortRef.current?.abort();
    modalPreviewAbortRef.current = null;
    setModalPreviewUrl(null);
    setModalPreviewLoading(false);
    audio.stop();
    setSelected(null);
  }, [audio]);

  // Dismiss spotlight/modal on Escape and stop audio if tab loses focus.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        closeModal();
        dismissSpotlight();
      }
    };
    const onBlur = () => dismissSpotlight();
    const onVisibility = () => {
      if (document.hidden) dismissSpotlight();
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [closeModal, dismissSpotlight]);

  // Clean up timers & requests on unmount.
  useEffect(() => {
    return () => {
      clearHoverIntent();
      modalPreviewAbortRef.current?.abort();
    };
  }, [clearHoverIntent]);

  // Clean up modal preview fetch on unmount / selection changes.
  useEffect(() => {
    return () => {
      modalPreviewAbortRef.current?.abort();
    };
  }, [selected]);

  const markImageFailed = useCallback((url: string) => {
    setFailedImages((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const renderRealArt = useCallback(
    (
      url: string | null,
      label: string,
      sizes = "(max-width: 767px) 45vw, (max-width: 1280px) 33vw, 25vw",
      priority = false
    ) => {
      if (isValidImageUrl(url) && !failedImages[url]) {
        return (
          <Image
            src={url}
            alt=""
            fill
            sizes={sizes}
            className="fm-img"
            decoding="async"
            priority={priority}
            loading={priority ? undefined : "lazy"}
            unoptimized={!isSpotifyImageUrl(url)}
            onError={() => markImageFailed(url)}
          />
        );
      }
      return <FallbackCover label={label} />;
    },
    [failedImages, markImageFailed]
  );

  const ranked = useMemo<WallNode[]>(() => {
    const customNodes: WallNode[] = dev.customMusic
      .filter((item) => {
        if (mode === "artists") return item.kind === "artist";
        if (mode === "albums") return item.kind === "album";
        return item.kind === "track";
      })
      .map((item, idx) => {
        if (mode === "artists") {
          const fakeArtist: Artist = {
            id: item.id,
            name: item.title,
            base: item.plays,
            avatar: item.avatar,
            palette: item.palette,
            albumId: item.id,
          };
          return {
            key: item.id,
            rank: idx + 1,
            title: item.title,
            sub: "Custom artist",
            meta: `${item.plays} plays`,
            weight: item.plays,
            imageUrl: null,
            art: <ArtistArt artist={fakeArtist} />,
            modalSub: `Custom artist · ${item.plays} plays`,
            previewTrackId: null,
            spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(item.title)}`,
            kind: "artists",
          };
        }
        const fakeAlbum: Album = {
          id: item.id,
          title: mode === "albums" ? item.title : item.album,
          artist: item.artist,
          artistId: item.id,
          year: item.year,
          base: item.plays,
          kind: item.artKind,
          palette: item.palette,
          tracks: [item.title],
        };
        return {
          key: item.id,
          rank: idx + 1,
          title: item.title,
          sub: item.artist,
          meta: item.at,
          weight: item.plays,
          imageUrl: null,
          art: <CoverArt album={fakeAlbum} />,
          modalSub:
            mode === "albums"
              ? `${item.artist} · ${item.year}`
              : `${item.artist} · ${item.album}`,
          previewTrackId: null,
          spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(`${item.artist} ${item.title}`)}`,
          kind: mode,
        };
      });

    if (mode === "artists") {
      const realNodes = artists.map((ar, idx) => ({
        key: `ar-${ar.artist_id}`,
        rank: customNodes.length + idx + 1,
        title: ar.name,
        sub: "Artist",
        meta: formatRelativeTime(ar.last_played_at),
        weight: recencyWeight(idx),
        imageUrl: isValidImageUrl(ar.image_url) ? ar.image_url : null,
        art: renderRealArt(ar.image_url, ar.name, undefined, idx < 4),
        modalSub: `Last played ${formatRelativeTime(ar.last_played_at)}`,
        previewTrackId: ar.preview_track_id || null,
        spotifyUrl:
          ar.spotify_url ||
          `https://open.spotify.com/search/${encodeURIComponent(ar.name)}`,
        kind: "artists" as const,
      }));
      return [...customNodes, ...realNodes];
    }

    if (mode === "albums") {
      const realNodes = albums.map((al, idx) => ({
        key: `al-${al.album_id}`,
        rank: customNodes.length + idx + 1,
        title: al.name,
        sub: al.artist_name,
        meta: formatRelativeTime(al.last_played_at),
        weight: recencyWeight(idx),
        imageUrl: isValidImageUrl(al.image_url) ? al.image_url : null,
        art: renderRealArt(al.image_url, al.name, undefined, idx < 4),
        modalSub: `${al.artist_name} · ${formatRelativeTime(al.last_played_at)}`,
        previewTrackId: al.preview_track_id || null,
        spotifyUrl:
          al.spotify_url ||
          `https://open.spotify.com/search/${encodeURIComponent(`${al.artist_name} ${al.name}`)}`,
        kind: "albums" as const,
      }));
      return [...customNodes, ...realNodes];
    }

    const realNodes = tracks.map((t, idx) => ({
      key: `tr-${t.track_id}-${t.played_at}`,
      rank: customNodes.length + idx + 1,
      title: t.name,
      sub: t.artist_name,
      meta: formatRelativeTime(t.played_at),
      weight: recencyWeight(idx),
      imageUrl: isValidImageUrl(t.image_url) ? t.image_url : null,
      art: renderRealArt(t.image_url, t.name, undefined, idx < 4),
      modalSub: `${t.artist_name} · ${formatRelativeTime(t.played_at)}`,
      previewTrackId: t.track_id,
      spotifyUrl:
        t.spotify_url ||
        `https://open.spotify.com/search/${encodeURIComponent(`${t.artist_name} ${t.name}`)}`,
      kind: "tracks" as const,
    }));
    return [...customNodes, ...realNodes];
  }, [mode, dev.customMusic, tracks, albums, artists, renderRealArt]);

  const hasEnough = ranked.length >= MIN_COLLAGE_ITEMS;

  type Placement = { node: WallNode; rect: TileRect };
  const placed = useMemo<Placement[]>(() => {
    if (!box || !hasEnough) return [];

    const rects = layoutWallRects(
      ranked.map((nd) => nd.weight),
      box,
      topHole,
      bottomHole
    );
    return ranked.map((node, i) => ({ node, rect: rects[i] }));
  }, [ranked, box, topHole, bottomHole, hasEnough]);

  const skeletonRects = useMemo<TileRect[]>(() => {
    if (!box || !loading || hasEnough) return [];
    const count = mode === "tracks" ? 24 : 20;
    const weights = Array.from({ length: count }, (_, i) => recencyWeight(i));
    return layoutWallRects(weights, box, topHole, bottomHole);
  }, [box, loading, hasEnough, mode, topHole, bottomHole]);

  const startTrackSpotlight = useCallback(
    async (node: WallNode) => {
      if (activeHoverKeyRef.current !== node.key) return;
      if (mode !== "tracks" || !isDesktop || selected) return;

      focusedKeyRef.current = node.key;
      setFocused(node);

      if (!node.previewTrackId) {
        audio.setStatus("unavailable");
        return;
      }

      const controller = new AbortController();
      previewAbortRef.current = controller;
      audio.setStatus("loading");

      try {
        const url = await fetchTrackPreview(node.previewTrackId, controller.signal);
        if (controller.signal.aborted || focusedKeyRef.current !== node.key) {
          return;
        }
        if (!url) {
          audio.setStatus("unavailable");
          return;
        }
        await audio.play(url);
      } catch (err) {
        if (isAbortError(err)) return;
        if (focusedKeyRef.current === node.key) {
          audio.setStatus("error");
        }
      } finally {
        if (previewAbortRef.current === controller) {
          previewAbortRef.current = null;
        }
      }
    },
    [audio, isDesktop, mode, selected]
  );

  const nodeByKey = useMemo(() => {
    const map = new Map<string, WallNode>();
    for (const node of ranked) map.set(node.key, node);
    return map;
  }, [ranked]);

  const handleNodePointerEnter = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDesktop || e.pointerType !== "mouse" || selected) return;
      const key = e.currentTarget.dataset.nodeKey;
      const node = key ? nodeByKey.get(key) : undefined;
      if (!node) return;

      setHoveredKey(node.key);
      if (mode !== "tracks") return;

      // Cancel any pending timer/fetch from previous tile so sweeping never hits backend.
      clearHoverIntent();
      activeHoverKeyRef.current = node.key;

      intentTimerRef.current = window.setTimeout(() => {
        intentTimerRef.current = null;
        if (activeHoverKeyRef.current === node.key) {
          void startTrackSpotlight(node);
        }
      }, PREVIEW_INTENT_MS);
    },
    [isDesktop, selected, nodeByKey, mode, clearHoverIntent, startTrackSpotlight]
  );

  const handleNodePointerLeave = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      resetTileTilt(e.currentTarget);
      if (
        e.relatedTarget instanceof Node &&
        e.currentTarget.contains(e.relatedTarget)
      ) {
        return;
      }
      const key = e.currentTarget.dataset.nodeKey;
      if (key && activeHoverKeyRef.current === key) {
        dismissSpotlight();
      } else if (key) {
        setHoveredKey((prev) => (prev === key ? null : prev));
      }
    },
    [dismissSpotlight]
  );

  const handleOpenModalFromEvent = useCallback(
    (e: ReactMouseEvent<HTMLDivElement> | ReactKeyboardEvent<HTMLDivElement>) => {
      const key = e.currentTarget.dataset.nodeKey;
      const node = key ? nodeByKey.get(key) : undefined;
      if (!node) return;
      dismissSpotlight();
      modalPreviewAbortRef.current?.abort();
      modalPreviewAbortRef.current = null;
      setModalPreviewUrl(null);
      setModalPreviewLoading(false);
      setSelected(node);
    },
    [dismissSpotlight, nodeByKey]
  );

  const handleNodeKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleOpenModalFromEvent(e);
      }
    },
    [handleOpenModalFromEvent]
  );

  const handleSwitchMode = useCallback(
    (next: Mode) => {
      dismissSpotlight();
      setMode(next);
    },
    [dismissSpotlight]
  );

  const handleToggleModalPreview = useCallback(async () => {
    if (!selected?.previewTrackId) return;

    if (modalPreviewUrl && audio.playingUrl === modalPreviewUrl && audio.isPlaying) {
      audio.stop();
      return;
    }

    if (modalPreviewUrl) {
      await audio.play(modalPreviewUrl);
      return;
    }

    const controller = new AbortController();
    modalPreviewAbortRef.current = controller;
    setModalPreviewLoading(true);
    try {
      const url = await fetchTrackPreview(selected.previewTrackId, controller.signal);
      if (controller.signal.aborted) return;
      setModalPreviewUrl(url);
      if (!url) {
        audio.setStatus("unavailable");
        return;
      }
      await audio.play(url);
    } catch (err) {
      if (isAbortError(err)) return;
      audio.setStatus("error");
    } finally {
      if (modalPreviewAbortRef.current === controller) {
        modalPreviewAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setModalPreviewLoading(false);
      }
    }
  }, [selected, modalPreviewUrl, audio]);

  function tiltMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!animationsEnabled || e.pointerType !== "mouse") return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty("--rx", `${(-py * MAX_TILT).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(px * MAX_TILT).toFixed(2)}deg`);
    el.style.setProperty("--gx", `${(50 + px * 100).toFixed(1)}%`);
    el.style.setProperty("--gy", `${(50 + py * 100).toFixed(1)}%`);
  }

  const modalIsPlaying = Boolean(
    modalPreviewUrl && audio.playingUrl === modalPreviewUrl && audio.isPlaying
  );

  return (
    <>
      <div className="fm-wall" ref={wallRef} data-ready={box ? "true" : "false"}>
        {!hasEnough ? (
          loading ? (
            <div className="fm-skeleton-grid" role="status" aria-live="polite" aria-busy="true">
              <span className="sr-only">Loading listening history...</span>
              {skeletonRects.map((rect, idx) => (
                <div
                  key={`skel-${mode}-${idx}`}
                  className="fm-skeleton-tile"
                  aria-hidden="true"
                  style={{
                    left: `${rect.x}px`,
                    top: `${rect.y}px`,
                    width: `${rect.w}px`,
                    height: `${rect.h}px`,
                    animationDelay: `${(idx % 6) * 0.09}s`,
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="fm-empty-wrap">
              {loadError ? (
                <div
                  className="fm-error-stage rise-in"
                  role="status"
                  aria-live="polite"
                  aria-label={`${loadError.status ?? "Offline"} ${loadError.label}`}
                >
                  <div className="http-status-emoji http-status-emoji-lg" aria-hidden="true">
                    <DizzyFaceIcon width={88} height={88} strokeWidth={1.5} />
                  </div>
                  <div className="http-status-stack">
                    <span className="http-status-code http-status-code-lg">
                      {loadError.status !== null ? loadError.status : "OFFLINE"}
                    </span>
                    <span className="http-status-meta http-status-meta-lg">
                      {loadError.label}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bento-card fm-empty-card rise-in" role="status" aria-live="polite">
                  <div className="fm-empty-icon" aria-hidden="true">
                    <Disc3 strokeWidth={1.8} />
                  </div>
                  <h2 className="fm-empty-title">
                    Waiting for the dev to play some music
                  </h2>
                  <p className="fm-empty-sub">
                    {ranked.length === 0
                      ? "No listening history synced yet. The collage appears once at least 10 items are played."
                      : `${ranked.length} of ${MIN_COLLAGE_ITEMS} played — the collage fills up once at least ${MIN_COLLAGE_ITEMS} ${mode} are logged.`}
                  </p>
                </div>
              )}
            </div>
          )
        ) : (
          placed.map(({ node, rect }) => {
            const d = Math.sqrt(rect.w * rect.h);
            const nameFs = clamp(12, d * 0.13, 26);
            const labelFs = clamp(10, d * 0.068, 13.5);
            const isHovered = isDesktop && hoveredKey === node.key;
            const isFocused = isDesktop && focused?.key === node.key;
            const targetScale =
              animationsEnabled && isHovered
                ? mode === "tracks"
                  ? 1.045
                  : 1.022
                : 1;

            return (
              <div
                key={node.key}
                role="button"
                tabIndex={0}
                className="fm-node"
                data-node-key={node.key}
                data-hovered={isHovered ? "true" : undefined}
                data-focused={isFocused ? "true" : undefined}
                style={
                  {
                    left: `${rect.x}px`,
                    top: `${rect.y}px`,
                    width: `${rect.w}px`,
                    height: `${rect.h}px`,
                    "--rx": "0deg",
                    "--ry": "0deg",
                    "--gx": "50%",
                    "--gy": "50%",
                  } as CSSProperties
                }
                onPointerEnter={handleNodePointerEnter}
                onPointerMove={tiltMove}
                onPointerLeave={handleNodePointerLeave}
                onPointerCancel={handleNodePointerLeave}
                onClick={handleOpenModalFromEvent}
                onKeyDown={handleNodeKeyDown}
                aria-label={`${node.title}${node.sub ? `, ${node.sub}` : ""}, ${node.meta}`}
              >
                {animationsEnabled ? (
                  <motion.div
                    className="fm-node-inner"
                    initial={false}
                    animate={{
                      scale: targetScale,
                    }}
                    transition={HOVER_POP_SPRING}
                  >
                    <div className="fm-art">{node.art}</div>
                    <div className="fm-shade" aria-hidden="true" />
                    <div className="fm-top" style={{ fontSize: `${labelFs}px` }} aria-hidden="true">
                      <span className="fm-rank">#{node.rank}</span>
                      <span className="fm-plays">{node.meta}</span>
                    </div>
                    <div className="fm-info" aria-hidden="true">
                      <h3 className="fm-name" style={{ fontSize: `${nameFs}px` }}>
                        {node.title}
                      </h3>
                      {node.sub && d > 64 && (
                        <p className="fm-sub" style={{ fontSize: `${Math.round(nameFs * 0.6)}px` }}>
                          {node.sub}
                        </p>
                      )}
                    </div>
                    <div className="fm-glare" aria-hidden="true" />
                  </motion.div>
                ) : (
                  <div className="fm-node-inner">
                    <div className="fm-art">{node.art}</div>
                    <div className="fm-shade" aria-hidden="true" />
                    <div className="fm-top" style={{ fontSize: `${labelFs}px` }} aria-hidden="true">
                      <span className="fm-rank">#{node.rank}</span>
                      <span className="fm-plays">{node.meta}</span>
                    </div>
                    <div className="fm-info" aria-hidden="true">
                      <h3 className="fm-name" style={{ fontSize: `${nameFs}px` }}>
                        {node.title}
                      </h3>
                      {node.sub && d > 64 && (
                        <p className="fm-sub" style={{ fontSize: `${Math.round(nameFs * 0.6)}px` }}>
                          {node.sub}
                        </p>
                      )}
                    </div>
                    <div className="fm-glare" aria-hidden="true" />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Recently Played full-page blur + 1:1 album spotlight (pointer-events: none) */}
      <AnimatePresence>
        {isDesktop && mode === "tracks" && focused && !selected && (
          <div className="fm-spotlight-layer" aria-hidden="true">
            <motion.div
              key="spotlight-backdrop"
              className="fm-spotlight-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={
                animationsEnabled
                  ? { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                  : { duration: 0 }
              }
            />
            <motion.div
              key={focused.key}
              className="fm-spotlight-card"
              initial={
                animationsEnabled
                  ? { opacity: 0, scale: 0.88, y: 12 }
                  : { opacity: 1 }
              }
              animate={
                animationsEnabled
                  ? { opacity: 1, scale: 1, y: 0 }
                  : { opacity: 1 }
              }
              exit={
                animationsEnabled
                  ? { opacity: 0, scale: 0.92, y: 6 }
                  : { opacity: 0 }
              }
              transition={
                animationsEnabled ? SPOTLIGHT_SPRING : { duration: 0 }
              }
            >
              <div className="fm-spotlight-art">
                {focused.imageUrl
                  ? renderRealArt(focused.imageUrl, focused.title, "(max-width: 767px) 80vw, 480px")
                  : focused.art}
              </div>
              <div className="fm-spotlight-scrim" />
              <div className="fm-spotlight-top">
                <span className="fm-spotlight-badge">#{focused.rank}</span>
                {focused.meta && (
                  <span className="fm-spotlight-badge">{focused.meta}</span>
                )}
              </div>
              <div className="fm-spotlight-bottom">
                <h2 className="fm-spotlight-title">{focused.title}</h2>
                <p className="fm-spotlight-artist">{focused.sub}</p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="fm-dock">
        <div className="fm-bar" role="group" aria-label="Library views">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              className="fm-ctl"
              data-active={mode === m.key ? "true" : undefined}
              onClick={() => handleSwitchMode(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {selected && (
        <div className="fm-modal-backdrop" onClick={closeModal}>
          <div
            className="fm-modal"
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="fm-modal-art" aria-hidden="true">
              {selected.imageUrl
                ? renderRealArt(selected.imageUrl, selected.title, "(max-width: 767px) 90vw, 480px")
                : selected.art}
            </div>
            <div className="fm-modal-panel">
              <div className="fm-modal-head">
                <div className="fm-modal-titles">
                  <h2>{selected.title}</h2>
                  <p>{selected.modalSub}</p>
                </div>
                <div className="fm-modal-actions">
                  <a
                    className="fm-icon-btn"
                    href={selected.spotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open in Spotify"
                  >
                    <ArrowUpRight width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    className="fm-icon-btn"
                    onClick={closeModal}
                    aria-label="Close details"
                  >
                    <X width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="fm-modal-meta-body">
                {selected.previewTrackId && (
                  <button
                    type="button"
                    className="fm-preview-btn"
                    onClick={() => void handleToggleModalPreview()}
                    disabled={modalPreviewLoading}
                  >
                    {modalPreviewLoading ? (
                      <LoaderCircle className="fm-spin" width={15} height={15} strokeWidth={2} aria-hidden="true" />
                    ) : modalIsPlaying ? (
                      <Pause width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                    ) : (
                      <Play width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                    )}
                    <span>
                      {modalPreviewLoading
                        ? "Loading preview..."
                        : modalIsPlaying
                          ? "Pause preview"
                          : "Play 30s preview"}
                    </span>
                  </button>
                )}

                <span className="fm-list-label">Details</span>
                <div className="fm-list">
                  <div className="fm-list-row fm-detail-row">
                    <span className="fm-detail-key">Type</span>
                    <span className="fm-detail-val">
                      {selected.kind === "tracks"
                        ? "Track"
                        : selected.kind === "albums"
                          ? "Album"
                          : "Artist"}
                    </span>
                  </div>
                  <div className="fm-list-row fm-detail-row">
                    <span className="fm-detail-key">Rank</span>
                    <span className="fm-detail-val">#{selected.rank}</span>
                  </div>
                  {selected.meta && (
                    <div className="fm-list-row fm-detail-row">
                      <span className="fm-detail-key">Last played</span>
                      <span className="fm-detail-val">{selected.meta}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
