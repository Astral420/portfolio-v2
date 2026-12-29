"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Album, Artist, CoverPalette } from "@/lib/data/music";

export type CustomMusicKind = "track" | "artist" | "album";

export type CustomMusicItem = {
  id: string;
  kind: CustomMusicKind;
  title: string;
  artist: string;
  album: string;
  plays: number;
  year: number;
  at: string;
  palette: CoverPalette;
  artKind: Album["kind"];
  avatar: Artist["avatar"];
};

export type CustomProject = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  status: string;
  period: string;
  mockVariant: "knocksense" | "cardflow" | "jobswipe" | "servify";
  tags: string[];
};

export type DevState = {
  hidePlaceholderMusic: boolean;
  customMusic: CustomMusicItem[];
  hiddenProjectSlugs: string[];
  customProjects: CustomProject[];
};

const STORAGE_KEY = "portfolio-dev-state-v1";
const DEV_EVENT = "portfolio-dev-store-update";

const DEFAULT_STATE: DevState = {
  hidePlaceholderMusic: false,
  customMusic: [],
  hiddenProjectSlugs: [],
  customProjects: [],
};

const DEFAULT_JSON = JSON.stringify(DEFAULT_STATE);

const PALETTES: CoverPalette[] = [
  ["#1d1f3a", "#3e4278", "#f3c969", "#eb8258"],
  ["#0d2d2e", "#1d6363", "#b8e9d8", "#3aa89e"],
  ["#331524", "#6e2948", "#f7a8c4", "#e06c9f"],
  ["#1c2329", "#364552", "#9ec5e6", "#5b8ab5"],
  ["#2c1f14", "#593e28", "#e8c084", "#b58446"],
  ["#1a1426", "#3d2d5c", "#c8a4f2", "#8e66c7"],
];

const ART_KINDS: Album["kind"][] = [
  "vinyl",
  "horizon",
  "prism",
  "waves",
  "grid",
  "beams",
  "cassette",
  "aurora",
  "ridges",
  "orbit",
];

const AVATARS: Artist["avatar"][] = [
  "monogram",
  "burst",
  "rings",
  "peaks",
  "disc",
  "stripes",
];

const SAMPLE_TITLES = [
  "Midnight Echo",
  "Velvet Static",
  "Paper Harbor",
  "Neon Transit",
  "Glass Horizon",
  "Amber Signal",
  "Subway Rain",
  "Cedar Tape",
  "Quiet Orbit",
  "Slow Drift",
];

const SAMPLE_ARTISTS = [
  "Loom & Wire",
  "Kestrel Park",
  "Tidal Glass",
  "Mono Field",
  "Harbor Club",
  "Night Index",
];

const SAMPLE_ALBUMS = [
  "Side B Sessions",
  "Late Commute",
  "Soft Telemetry",
  "Warm Frequencies",
  "After Hours LP",
  "Static Postcards",
];

const SAMPLE_PROJECT_NAMES = [
  "Kiteframe",
  "Benchlog",
  "Spooler",
  "Tidewatch",
  "Fieldbook",
  "Snapgrid",
  "Loomdesk",
];

const LOREM_TAGLINES = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
  "Sed do eiusmod tempor incididunt ut labore et dolore.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco.",
  "Duis aute irure dolor in reprehenderit in voluptate velit.",
];

const LOREM_DESC =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";

const MOCK_VARIANTS: CustomProject["mockVariant"][] = [
  "knocksense",
  "cardflow",
  "jobswipe",
  "servify",
];

const IS_PROD = process.env.NODE_ENV === "production";

function subscribe(callback: () => void) {
  if (IS_PROD) return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(DEV_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(DEV_EVENT, callback);
  };
}

function getSnapshot(): string {
  if (IS_PROD) return DEFAULT_JSON;
  try {
    return localStorage.getItem(STORAGE_KEY) ?? DEFAULT_JSON;
  } catch {
    return DEFAULT_JSON;
  }
}

function getServerSnapshot(): string {
  return DEFAULT_JSON;
}

export function readDevState(): DevState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<DevState>;
    return {
      hidePlaceholderMusic: Boolean(parsed.hidePlaceholderMusic),
      customMusic: Array.isArray(parsed.customMusic) ? parsed.customMusic : [],
      hiddenProjectSlugs: Array.isArray(parsed.hiddenProjectSlugs)
        ? parsed.hiddenProjectSlugs
        : [],
      customProjects: Array.isArray(parsed.customProjects)
        ? parsed.customProjects
        : [],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function writeDevState(next: DevState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  window.dispatchEvent(new Event(DEV_EVENT));
}

export function updateDevState(updater: (prev: DevState) => DevState) {
  writeDevState(updater(readDevState()));
}

export function useDevState(): DevState {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return useMemo(() => {
    try {
      const parsed = JSON.parse(raw) as Partial<DevState>;
      return {
        hidePlaceholderMusic: Boolean(parsed.hidePlaceholderMusic),
        customMusic: Array.isArray(parsed.customMusic) ? parsed.customMusic : [],
        hiddenProjectSlugs: Array.isArray(parsed.hiddenProjectSlugs)
          ? parsed.hiddenProjectSlugs
          : [],
        customProjects: Array.isArray(parsed.customProjects)
          ? parsed.customProjects
          : [],
      };
    } catch {
      return DEFAULT_STATE;
    }
  }, [raw]);
}

function pick<T>(arr: readonly T[], idx: number): T {
  return arr[Math.abs(idx) % arr.length];
}

export function makeCustomMusic(
  kind: CustomMusicKind,
  input?: { title?: string; artist?: string; album?: string; plays?: number }
): CustomMusicItem {
  const seed = Date.now() + Math.floor(Math.random() * 10000);
  const title =
    input?.title?.trim() ||
    (kind === "artist"
      ? pick(SAMPLE_ARTISTS, seed)
      : kind === "album"
        ? pick(SAMPLE_ALBUMS, seed)
        : pick(SAMPLE_TITLES, seed));
  const artist = input?.artist?.trim() || pick(SAMPLE_ARTISTS, seed + 1);
  const album = input?.album?.trim() || pick(SAMPLE_ALBUMS, seed + 2);
  const plays = input?.plays && input.plays > 0 ? Math.round(input.plays) : 40 + (seed % 420);

  return {
    id: `dev-${kind}-${seed}`,
    kind,
    title,
    artist: kind === "artist" ? title : artist,
    album: kind === "album" ? title : album,
    plays,
    year: 2020 + (seed % 7),
    at: "Just now",
    palette: pick(PALETTES, seed),
    artKind: pick(ART_KINDS, seed),
    avatar: pick(AVATARS, seed),
  };
}

export function makeCustomProject(nameInput?: string): CustomProject {
  const seed = Date.now() + Math.floor(Math.random() * 10000);
  const name = nameInput?.trim() || `${pick(SAMPLE_PROJECT_NAMES, seed)} ${seed % 99}`;
  const slugBase = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return {
    slug: `${slugBase || "project"}-${seed % 1000}`,
    name,
    tagline: pick(LOREM_TAGLINES, seed),
    description: LOREM_DESC,
    status: seed % 2 === 0 ? "In progress" : "Prototype",
    period: "2026 - Present",
    mockVariant: pick(MOCK_VARIANTS, seed),
    tags: ["Lorem", "Ipsum", "Placeholder"],
  };
}
