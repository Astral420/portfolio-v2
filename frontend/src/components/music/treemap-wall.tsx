"use client";

/**
 * The /music listening wall - a 1:1 recreation of ruu.by's Last.fm tab:
 * a full-viewport squarified treemap of cover art that wraps around BOTH
 * the floating top nav bar and the floating bottom dock (Artists, Tracks,
 * Albums — no date options).
 *
 * Connected to the dev debug store so placeholder music can be removed/restored
 * and custom artists/tracks/albums can be added live. When fewer than
 * MIN_COLLAGE_ITEMS (10) items exist for the active view, a centered waiting
 * status card is shown instead of the collage.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { animate } from "framer-motion";
import { ArrowUpRight, Disc3, X } from "lucide-react";
import { squarify, type TileRect } from "@/components/music/treemap";
import { ArtistArt, CoverArt } from "@/components/music/covers";
import {
  albumById,
  albumTracklist,
  artists,
  playsFor,
  recentAlbums,
  recentScrobbles,
  type Album,
  type Artist,
} from "@/lib/music";
import { useDevState } from "@/lib/dev-store";
import { useNavigationMotion } from "@/components/motion-provider";
import {
  MUSIC_DOCK_Y_KEYFRAMES,
  MUSIC_DOCK_Y_TRANSITION,
  NAV_SETTLED_EVENT,
} from "@/lib/motion";

type Mode = "artists" | "tracks" | "albums";

const MODES: { key: Mode; label: string }[] = [
  { key: "tracks", label: "Recently Played" },
  { key: "artists", label: "Artists" },
  { key: "albums", label: "Albums" },
];

const MIN_COLLAGE_ITEMS = 10;
const MAX_TILT = 10;

type WallNode = {
  key: string;
  title: string;
  sub: string;
  meta: string;
  weight: number;
  art: ReactNode;
  modalSub: string;
  listLabel: string;
  rows: { name: string; right: string }[];
  spotifyQuery: string;
};

type HoleRect = { x: number; y: number; w: number; h: number };

function clamp(min: number, v: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function sameHole(a: HoleRect | null, b: HoleRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function TreemapWall() {
  const [mode, setMode] = useState<Mode>("tracks");
  const [selected, setSelected] = useState<WallNode | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [topHole, setTopHole] = useState<HoleRect | null>(null);
  const [bottomHole, setBottomHole] = useState<HoleRect | null>(null);
  const wallRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const dev = useDevState();
  const { animationsEnabled, transitionKind, transitionId } =
    useNavigationMotion();

  // Upward bounce on the bottom control dock when transitioning from Home -> Music
  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (!dock || !animationsEnabled || transitionKind !== "home-to-music") return;

    const controls = animate(
      dock,
      {
        x: "-50%",
        y: MUSIC_DOCK_Y_KEYFRAMES,
      },
      MUSIC_DOCK_Y_TRANSITION
    );

    let cancelled = false;
    controls.finished.then(() => {
      if (cancelled) return;
      dock.style.transform = "";
      window.dispatchEvent(new Event(NAV_SETTLED_EVENT));
    });

    return () => {
      cancelled = true;
      controls.stop();
      dock.style.transform = "";
    };
  }, [animationsEnabled, transitionKind, transitionId]);

  // Measure the wall, the floating top nav bar, and the floating bottom dock.
  // Both bars punch clean holes so the collage wraps around them edge-to-edge.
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

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ranked = useMemo<WallNode[]>(() => {
    const customNodes: WallNode[] = dev.customMusic
      .filter((item) => {
        if (mode === "artists") return item.kind === "artist";
        if (mode === "albums") return item.kind === "album";
        return item.kind === "track";
      })
      .map((item) => {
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
            title: item.title,
            sub: "Custom artist",
            meta: `${item.plays} plays`,
            weight: item.plays,
            art: <ArtistArt artist={fakeArtist} />,
            modalSub: `Custom artist · ${item.plays} plays`,
            listLabel: "Top tracks",
            rows: [{ name: `${item.title} (Demo Track)`, right: `${item.plays} plays` }],
            spotifyQuery: item.title,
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
          title: item.title,
          sub: item.artist,
          meta: item.at,
          weight: item.plays,
          art: <CoverArt album={fakeAlbum} />,
          modalSub:
            mode === "albums"
              ? `${item.artist} · ${item.year}`
              : `${item.artist} · ${item.album}`,
          listLabel: mode === "albums" ? "Tracklist" : "From the album",
          rows: [{ name: item.title, right: `${item.plays} plays` }],
          spotifyQuery: `${item.artist} ${item.title}`,
        };
      });

    if (dev.hidePlaceholderMusic) {
      return customNodes;
    }

    if (mode === "artists") {
      const builtIn = [...artists]
        .map((artist) => {
          const plays = playsFor(artist.base, artist.id);
          const album = albumById(artist.albumId);
          return {
            key: `ar-${artist.id}`,
            title: artist.name,
            sub: album ? album.title : "Artist",
            meta: `${plays} plays`,
            weight: plays,
            art: <ArtistArt artist={artist} />,
            modalSub: album ? `Artist · ${album.title} (${album.year})` : "Artist",
            listLabel: "Top tracks",
            rows: album
              ? albumTracklist(album.id).map((r) => ({
                  name: r.title,
                  right: `${r.plays} plays`,
                }))
              : [],
            spotifyQuery: artist.name,
          };
        })
        .sort((a, b) => b.weight - a.weight);
      return [...customNodes, ...builtIn];
    }

    if (mode === "albums") {
      const builtIn = recentAlbums.map(({ albumId, at }) => {
        const album = albumById(albumId);
        const weight = album ? playsFor(album.base, album.id) : 1;
        return {
          key: `al-${albumId}`,
          title: album?.title ?? albumId,
          sub: album?.artist ?? "",
          meta: at,
          weight,
          art: album ? <CoverArt album={album} /> : null,
          modalSub: album ? `${album.artist} · ${album.year}` : "",
          listLabel: "Tracklist",
          rows: albumTracklist(albumId).map((r) => ({
            name: r.title,
            right: `${r.plays} plays`,
          })),
          spotifyQuery: album ? `${album.artist} ${album.title}` : albumId,
        };
      });
      return [...customNodes, ...builtIn];
    }

    const builtIn = recentScrobbles.map((s) => {
      const album = albumById(s.albumId);
      const trackRow = albumTracklist(s.albumId).find((t) => t.title === s.track);
      const plays = trackRow?.plays ?? 1;
      return {
        key: s.key,
        title: s.track,
        sub: s.artist,
        meta: s.at,
        weight: Math.max(1, plays),
        art: album ? <CoverArt album={album} /> : null,
        modalSub: album ? `${s.artist} · ${album.title}` : s.artist,
        listLabel: "From the album",
        rows: albumTracklist(s.albumId).map((r) => ({
          name: r.title,
          right: `${r.plays} plays`,
        })),
        spotifyQuery: `${s.artist} ${s.track}`,
      };
    });
    return [...customNodes, ...builtIn];
  }, [mode, dev.customMusic, dev.hidePlaceholderMusic]);

  const hasEnough = ranked.length >= MIN_COLLAGE_ITEMS;

  type Placement = { node: WallNode; rect: TileRect };
  const placed = useMemo<Placement[]>(() => {
    if (!box || !hasEnough) return [];

    // Clean 3-column decomposition matching ruu.by/lastfm:
    // full-height left & right columns flanking the shared center bars,
    // and the center column strictly between top nav and bottom dock.
    // Zero skinny horizontal strips and zero cropped monograms.
    const topY = topHole ? topHole.y + topHole.h : 0;
    const bottomY = bottomHole ? bottomHole.y : box.h;
    const centerH = Math.max(0, bottomY - topY);

    const regions: TileRect[] = [];

    const hasTopSides = Boolean(topHole && topHole.w < box.w);
    const hasBottomSides = Boolean(bottomHole && bottomHole.w < box.w);

    if (hasTopSides && topHole) {
      const leftW = hasBottomSides && bottomHole ? Math.min(topHole.x, bottomHole.x) : topHole.x;
      const rightEdge =
        hasBottomSides && bottomHole
          ? Math.max(topHole.x + topHole.w, bottomHole.x + bottomHole.w)
          : topHole.x + topHole.w;
      const rightW = box.w - rightEdge;

      if (leftW >= 96) regions.push({ x: 0, y: 0, w: leftW, h: box.h });
      if (rightW >= 96) regions.push({ x: rightEdge, y: 0, w: rightW, h: box.h });
      if (centerH >= 72) {
        regions.push({ x: leftW, y: topY, w: Math.max(0, rightEdge - leftW), h: centerH });
      }
    } else if (centerH >= 72) {
      // Narrow viewport: single band strictly between top nav and bottom dock.
      regions.push({ x: 0, y: topY, w: box.w, h: centerH });
    }

    if (regions.length === 0) regions.push({ x: 0, y: 0, w: box.w, h: box.h });

    // Share tiles proportionally to each region's area.
    const n = ranked.length;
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

    const out: Placement[] = [];
    let start = 0;
    regions.forEach((r, ri) => {
      const chunk = ranked.slice(start, start + counts[ri]);
      if (chunk.length === 0) return;
      start += chunk.length;
      const rects = squarify(
        chunk.map((nd) => nd.weight),
        r.w,
        r.h,
        6
      );
      chunk.forEach((node, i) => {
        out.push({
          node,
          rect: {
            x: rects[i].x + r.x,
            y: rects[i].y + r.y,
            w: rects[i].w,
            h: rects[i].h,
          },
        });
      });
    });
    return out;
  }, [ranked, box, topHole, bottomHole, hasEnough]);

  function tiltMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse") return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty("--rx", `${(-py * MAX_TILT).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(px * MAX_TILT).toFixed(2)}deg`);
    el.style.setProperty("--gx", `${(50 + px * 100).toFixed(1)}%`);
    el.style.setProperty("--gy", `${(50 + py * 100).toFixed(1)}%`);
  }

  function tiltLeave(e: ReactPointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--gx", "50%");
    el.style.setProperty("--gy", "50%");
  }

  return (
    <>
      <div className="fm-wall" ref={wallRef} data-ready={box ? "true" : "false"}>
        {!hasEnough ? (
          <div className="fm-empty-wrap">
            <div className="bento-card fm-empty-card rise-in" role="status" aria-live="polite">
              <div className="fm-empty-icon" aria-hidden="true">
                <Disc3 strokeWidth={1.8} />
              </div>
              <h2 className="fm-empty-title">Waiting for the dev to play some music</h2>
              <p className="fm-empty-sub">
                {ranked.length === 0
                  ? "No listening history fetched yet. The collage appears once at least 10 items are played."
                  : `${ranked.length} of ${MIN_COLLAGE_ITEMS} played — the collage fills up once at least ${MIN_COLLAGE_ITEMS} ${mode} are logged.`}
              </p>
            </div>
          </div>
        ) : (
          placed.map(({ node, rect }, i) => {
            const d = Math.sqrt(rect.w * rect.h);
            const nameFs = clamp(12, d * 0.13, 28);
            const labelFs = clamp(10, d * 0.068, 13.5);
            return (
              <div
                key={node.key}
                role="button"
                tabIndex={0}
                className="fm-node"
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
                onPointerMove={tiltMove}
                onPointerLeave={tiltLeave}
                onPointerCancel={tiltLeave}
                onClick={() => setSelected(node)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(node);
                  }
                }}
                aria-label={`${node.title}${node.sub ? `, ${node.sub}` : ""}, ${node.meta}`}
              >
                <div className="fm-art">{node.art}</div>
                <div className="fm-shade" aria-hidden="true" />
                <div className="fm-top" style={{ fontSize: `${labelFs}px` }} aria-hidden="true">
                  <span className="fm-rank">#{i + 1}</span>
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
            );
          })
        )}
      </div>

      <div ref={dockRef} className="fm-dock">
        <div className="fm-bar" role="group" aria-label="Library views">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              className="fm-ctl"
              data-active={mode === m.key ? "true" : undefined}
              onClick={() => setMode(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {selected && (
        <div className="fm-modal-backdrop" onClick={() => setSelected(null)}>
          <div
            className="fm-modal"
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="fm-modal-art" aria-hidden="true">
              {selected.art}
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
                    href={`https://open.spotify.com/search/${encodeURIComponent(selected.spotifyQuery)}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open in Spotify"
                  >
                    <ArrowUpRight width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    className="fm-icon-btn"
                    onClick={() => setSelected(null)}
                    aria-label="Close details"
                  >
                    <X width={15} height={15} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <span className="fm-list-label">{selected.listLabel}</span>
              <div className="fm-list">
                {selected.rows.map((row, i) => (
                  <div className="fm-list-row" key={`${row.name}-${i}`}>
                    <span className="fm-list-rank">{i + 1}</span>
                    <span className="fm-list-name">{row.name}</span>
                    <span className="fm-list-plays">{row.right}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
