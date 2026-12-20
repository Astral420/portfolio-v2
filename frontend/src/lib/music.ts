/**
 * Fictional listening data for the /music page - a Last.fm-style listening
 * wall synced from (fictional) Spotify. All values are static and
 * deterministic so SSR and client renders stay identical.
 *
 * Structure mirrors ruu.by's /lastfm tab with three views: Recently Played
 * (a scrobble feed), My Playlists (mixtape covers) and Recently Played
 * Albums. The wall sizes tiles by weight - track count for playlists,
 * uniform tiles for the recency feeds.
 */

function hash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
  }
  return h >>> 0;
}

/** Deterministic all-time play count for a base value and entity id. */
export function playsFor(base: number, id: string): number {
  const j = 0.88 + (hash(id) % 240) / 1000; // 0.88 .. 1.12
  return Math.max(1, Math.round(base * j));
}

export type CoverPalette = [string, string, string, string];

export type Album = {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  year: number;
  base: number;
  kind:
    | "vinyl"
    | "horizon"
    | "prism"
    | "waves"
    | "grid"
    | "beams"
    | "cassette"
    | "aurora"
    | "ridges"
    | "orbit";
  palette: CoverPalette;
  /** track names, index 0 is the album's most-played song */
  tracks: string[];
};

export type Artist = {
  id: string;
  name: string;
  base: number;
  avatar:
    | "monogram"
    | "burst"
    | "rings"
    | "peaks"
    | "disc"
    | "stripes";
  palette: CoverPalette;
  albumId: string;
};

type Seed = {
  id: string;
  title: string;
  artist: string;
  year: number;
  base: number;
  kind: Album["kind"];
  avatar: Artist["avatar"];
  palette: CoverPalette;
  tracks: string[];
};

const seeds: Seed[] = [
  {
    id: "harbor-tapes", title: "Harbor Tapes", artist: "Marina Motel", year: 2024, base: 1240,
    kind: "vinyl", avatar: "disc", palette: ["#0e3a45", "#17635a", "#ecd9a8", "#081f26"],
    tracks: ["Slow Coast", "Pelican Wing", "Dry Dock", "Winter Mooring", "Lantern Row"],
  },
  {
    id: "night-bus", title: "Night Bus", artist: "Vesper Lines", year: 2023, base: 980,
    kind: "horizon", avatar: "monogram", palette: ["#0d1230", "#2a3168", "#f7c85e", "#ef9330"],
    tracks: ["Night Bus", "Route 9 Reprise", "Overpass Lights", "Last Stop Diner", "Sodium Glow"],
  },
  {
    id: "signal-fires", title: "Signal Fires", artist: "Ember Watch", year: 2020, base: 930,
    kind: "orbit", avatar: "rings", palette: ["#4a2214", "#1a0d08", "#e8843c", "#ffd9a8"],
    tracks: ["Signal Fire", "Watchtower", "Ember Line", "Smoke Codes", "Ridge Beacon"],
  },
  {
    id: "meridian", title: "Meridian", artist: "North by Sea", year: 2022, base: 860,
    kind: "waves", avatar: "rings", palette: ["#05202c", "#0e5060", "#dff5f1", "#248489"],
    tracks: ["Meridian", "Longitude Love", "Dead Reckoning", "Chart Room", "Starfix"],
  },
  {
    id: "low-tide-radio", title: "Low Tide Radio", artist: "Salt Circuit", year: 2021, base: 810,
    kind: "beams", avatar: "stripes", palette: ["#eedcb8", "#dcbd92", "#c96f3b", "#e39a5c"],
    tracks: ["Low Tide Radio", "Beach Wheel", "Sand in the Dial", "AM Shoreline", "Kelp Song"],
  },
  {
    id: "paper-skies", title: "Paper Skies", artist: "Ferry Lights", year: 2025, base: 720,
    kind: "prism", avatar: "burst", palette: ["#e3ecf1", "#a7bcca", "#e2725b", "#3e5f80"],
    tracks: ["Paper Skies", "Fold-Out Map", "Torn Corner", "Skywriting", "Two-Page Spread"],
  },
  {
    id: "dial-tones", title: "Dial Tones", artist: "The Busy Line", year: 2022, base: 690,
    kind: "cassette", avatar: "monogram", palette: ["#2b2140", "#4a3b78", "#f0b8d0", "#8f7bb8"],
    tracks: ["Dial Tones", "Busy Signal", "Hold Music", "Wrong Number", "Rotary Heart"],
  },
  {
    id: "static-bloom", title: "Static Bloom", artist: "Glass Fern", year: 2024, base: 640,
    kind: "grid", avatar: "peaks", palette: ["#161c16", "#2d382d", "#b9e48e", "#e6f7bd"],
    tracks: ["Static Bloom", "Greenhouse Hiss", "Slow Fern", "Fern Unfurls", "Bloom Cycle"],
  },
  {
    id: "kite-weather", title: "Kite Weather", artist: "Kite Theory", year: 2023, base: 620,
    kind: "horizon", avatar: "stripes", palette: ["#3a1230", "#7d2a3f", "#f5b1d1", "#e88a5a"],
    tracks: ["Kite Weather", "Tail Wind", "Spool & Line", "Grounded", "Uplift"],
  },
  {
    id: "half-light", title: "Half Light", artist: "Gilded Hour", year: 2024, base: 540,
    kind: "prism", avatar: "disc", palette: ["#20160c", "#4a3216", "#e8b25a", "#f5dfa8"],
    tracks: ["Half Light", "Brass Hour", "Dimmer Switch", "Golden Sixty", "Afterglow"],
  },
  {
    id: "northlight", title: "Northlight", artist: "Polar Postal", year: 2023, base: 560,
    kind: "aurora", avatar: "burst", palette: ["#0a1c2b", "#12304a", "#58e0a8", "#8a7ff0"],
    tracks: ["Northlight", "Polar Post", "Stamp the Sky", "Return to Sender Bay", "Cold Magnolia"],
  },
  {
    id: "receipts", title: "Receipts", artist: "Paper Millions", year: 2023, base: 510,
    kind: "cassette", avatar: "burst", palette: ["#2e1418", "#5a2a30", "#e88a96", "#b55560"],
    tracks: ["Receipts", "Paper Millions", "Ledger Line", "Carbon Copy", "Small Print"],
  },
  {
    id: "gypsum", title: "Gypsum", artist: "Marble Season", year: 2025, base: 470,
    kind: "ridges", avatar: "peaks", palette: ["#f2ede2", "#dcd4c3", "#d99e56", "#556179"],
    tracks: ["Gypsum", "Marble Season", "Plaster Cast", "Quarry Song", "Soft Rock"],
  },
  {
    id: "folding-maps", title: "Folding Maps", artist: "Cartographer", year: 2022, base: 480,
    kind: "grid", avatar: "monogram", palette: ["#12222e", "#25445a", "#9fc8e8", "#5a8fb5"],
    tracks: ["Folding Maps", "Crease Lines", "Terrain Heart", "Scale Bars", "Legend"],
  },
  {
    id: "buoy-calls", title: "Buoy Calls", artist: "Sea Static", year: 2021, base: 430,
    kind: "waves", avatar: "rings", palette: ["#0d1f24", "#1f4550", "#7fd0c9", "#39707a"],
    tracks: ["Buoy Calls", "Bell Buoy", "Channel Mark", "Mooring Song", "Salt Latitudes"],
  },
  {
    id: "rush-hour-lull", title: "Rush Hour Lull", artist: "Slow Commute", year: 2024, base: 410,
    kind: "horizon", avatar: "monogram", palette: ["#1a1830", "#3c3462", "#c9a1e8", "#8878c9"],
    tracks: ["Rush Hour Lull", "Platform Song", "Coffee Breath", "Signal Crossing", "Window Seat"],
  },
  {
    id: "mill-pond", title: "Mill Pond", artist: "Mill & Main", year: 2020, base: 390,
    kind: "beams", avatar: "stripes", palette: ["#1d2b18", "#3a5426", "#a8c96f", "#6f9440"],
    tracks: ["Mill Pond", "Paddle Wheel", "Grainsack", "Waterline", "Old Blades"],
  },
  {
    id: "brackish", title: "Brackish", artist: "Oyster Run", year: 2022, base: 350,
    kind: "orbit", avatar: "peaks", palette: ["#0f2420", "#1d4038", "#5ad0b0", "#2a7a68"],
    tracks: ["Brackish", "Oyster Run", "Salt Mouth", "Estuary Song", "Half-Sea"],
  },
  {
    id: "margin-sketches", title: "Margin Sketches", artist: "Field Notes", year: 2023, base: 320,
    kind: "prism", avatar: "rings", palette: ["#e9edde", "#c2cbb0", "#5a7a4a", "#8aa06f"],
    tracks: ["Margin Sketches", "Footnote", "Ink Smudge", "Chapter End", "Blotted Line"],
  },
  {
    id: "dust-and-am", title: "Dust & AM", artist: "Attic Radio", year: 2021, base: 300,
    kind: "cassette", avatar: "stripes", palette: ["#241c12", "#463722", "#c9a15f", "#8a6f3f"],
    tracks: ["Dust & AM", "Static Prayer", "Tube Warmth", "Late Broadcast", "Coil Song"],
  },
  {
    id: "thaw", title: "Thaw", artist: "Winter Coil", year: 2024, base: 280,
    kind: "aurora", avatar: "burst", palette: ["#141026", "#2d2447", "#b08ae8", "#7a5ac9"],
    tracks: ["Thaw", "Winter Coil", "Ice Melt", "First Puddle", "Frostbite Waltz"],
  },
  {
    id: "tideline", title: "Tideline", artist: "Pelican Sound", year: 2020, base: 260,
    kind: "waves", avatar: "peaks", palette: ["#072630", "#12505c", "#8ae0d5", "#43a89c"],
    tracks: ["Tideline", "Shorebirds", "Foam Trace", "Driftwood Song", "Long Ebb"],
  },
  {
    id: "stowaway", title: "Stowaway", artist: "Copper Valise", year: 2019, base: 240,
    kind: "vinyl", avatar: "disc", palette: ["#2e1a10", "#5a3a1f", "#e8a86f", "#a86f3f"],
    tracks: ["Stowaway", "Copper Valise", "Cargo Hold", "Portside", "Manifest"],
  },
  {
    id: "third-shift", title: "Third Shift", artist: "Night Shift Choir", year: 2022, base: 210,
    kind: "grid", avatar: "monogram", palette: ["#12141a", "#262c38", "#d9c46f", "#8a8a55"],
    tracks: ["Third Shift", "Punch Clock", "Graveyard Grace", "Double Time", "Break Room Lights"],
  },
  {
    id: "compass-logs", title: "Compass Logs", artist: "North Arrow", year: 2019, base: 190,
    kind: "orbit", avatar: "rings", palette: ["#1a1d24", "#333845", "#a8b8c9", "#5a6a7f"],
    tracks: ["Compass Logs", "North Arrow", "True Bearing", "Declination", "Set & Drift"],
  },
];

export const albums: Album[] = seeds.map((s) => ({
  id: s.id,
  title: s.title,
  artist: s.artist,
  artistId: s.artist.toLowerCase().replace(/[^a-z]+/g, "-"),
  year: s.year,
  base: s.base,
  kind: s.kind,
  palette: s.palette,
  tracks: s.tracks,
}));

export const artists: Artist[] = seeds.map((s) => ({
  id: s.artist.toLowerCase().replace(/[^a-z]+/g, "-"),
  name: s.artist,
  base: Math.round(s.base * 1.18),
  avatar: s.avatar,
  palette: s.palette,
  albumId: s.id,
}));

const SHARE = [0.42, 0.3, 0.24, 0.19, 0.15];

export function albumById(id: string): Album | undefined {
  return albums.find((a) => a.id === id);
}

export function artistById(id: string): Artist | undefined {
  return artists.find((a) => a.id === id);
}

/** The album's songs ranked by all-time plays - the detail modal list. */
export function albumTracklist(albumId: string): { title: string; plays: number }[] {
  const album = albumById(albumId);
  if (!album) return [];
  return album.tracks
    .map((t, i) => ({
      title: t,
      plays: playsFor(Math.round(album.base * SHARE[i]), `${albumId}-${i}`),
    }))
    .sort((a, b) => b.plays - a.plays);
}

/* --- Recently Played: the scrobble feed -------------------------------- */

export type Scrobble = {
  key: string;
  track: string;
  artist: string;
  albumId: string;
  albumTitle: string;
  at: string;
};

// [album id, track index, time label] - most recent first
const SCROBBLE_SEED: [string, number, string][] = [
  ["night-bus", 0, "18 min ago"],
  ["harbor-tapes", 0, "42 min ago"],
  ["paper-skies", 0, "1 h ago"],
  ["signal-fires", 0, "2 h ago"],
  ["dial-tones", 1, "3 h ago"],
  ["meridian", 0, "4 h ago"],
  ["gypsum", 0, "6 h ago"],
  ["night-bus", 2, "8 h ago"],
  ["low-tide-radio", 0, "10 h ago"],
  ["harbor-tapes", 0, "12 h ago"],
  ["northlight", 0, "Yesterday"],
  ["receipts", 0, "Yesterday"],
  ["paper-skies", 2, "Yesterday"],
  ["signal-fires", 2, "Yesterday"],
  ["static-bloom", 0, "2 d ago"],
  ["kite-weather", 0, "2 d ago"],
  ["meridian", 2, "2 d ago"],
  ["dial-tones", 0, "3 d ago"],
  ["rush-hour-lull", 0, "3 d ago"],
  ["harbor-tapes", 2, "4 d ago"],
  ["stowaway", 0, "5 d ago"],
  ["half-light", 0, "6 d ago"],
  ["margin-sketches", 1, "1 w ago"],
  ["compass-logs", 0, "1 w ago"],
];

export const recentScrobbles: Scrobble[] = SCROBBLE_SEED.map(
  ([albumId, i, at], pos) => {
    const album = albumById(albumId);
    return {
      key: `${albumId}-${i}-${pos}`,
      track: album ? album.tracks[i] : "Unknown track",
      artist: album ? album.artist : "",
      albumId,
      albumTitle: album ? album.title : "",
      at,
    };
  }
);

/* --- My Playlists ------------------------------------------------------- */

export type Playlist = {
  id: string;
  name: string;
  count: number;
  albumIds: [string, string, string, string];
};

const PLAYLIST_SEED: { name: string; albums: [string, string, string, string]; count: number }[] = [
  { name: "Deep Blue Hours", albums: ["harbor-tapes", "meridian", "buoy-calls", "tideline"], count: 16 },
  { name: "Amber Static", albums: ["low-tide-radio", "dust-and-am", "half-light", "third-shift"], count: 14 },
  { name: "Night Drive 9", albums: ["night-bus", "rush-hour-lull", "dial-tones", "stowaway"], count: 15 },
  { name: "Fog Signal", albums: ["northlight", "brackish", "mill-pond", "compass-logs"], count: 12 },
  { name: "Tape Hiss Sunday", albums: ["dust-and-am", "gypsum", "margin-sketches", "receipts"], count: 13 },
  { name: "Last Ferry Home", albums: ["tideline", "harbor-tapes", "buoy-calls", "folding-maps"], count: 14 },
  { name: "Paper Moon", albums: ["paper-skies", "kite-weather", "dial-tones", "thaw"], count: 12 },
  { name: "Ember Line", albums: ["signal-fires", "static-bloom", "brackish", "receipts"], count: 13 },
  { name: "Gold Hour", albums: ["half-light", "gypsum", "stowaway", "low-tide-radio"], count: 14 },
];

export const playlists: Playlist[] = PLAYLIST_SEED.map((p, i) => ({
  id: `pl-${i + 1}-${p.name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
  name: p.name,
  count: p.count,
  albumIds: p.albums,
}));

/** Playlist track list: round-robin across the playlist's four seed albums. */
export function playlistTracks(p: Playlist): { title: string; artist: string; albumTitle: string }[] {
  const out: { title: string; artist: string; albumTitle: string }[] = [];
  for (let k = 0; k < p.count; k++) {
    const album = albumById(p.albumIds[k % 4]);
    if (!album) continue;
    const idx = Math.floor(k / 4) % album.tracks.length;
    out.push({ title: album.tracks[idx], artist: album.artist, albumTitle: album.title });
  }
  return out;
}

/* --- Recently Played Albums --------------------------------------------- */

export const recentAlbums: { albumId: string; at: string }[] = [
  { albumId: "night-bus", at: "Today" },
  { albumId: "harbor-tapes", at: "Today" },
  { albumId: "paper-skies", at: "Yesterday" },
  { albumId: "signal-fires", at: "Yesterday" },
  { albumId: "meridian", at: "2 d ago" },
  { albumId: "dial-tones", at: "3 d ago" },
  { albumId: "gypsum", at: "3 d ago" },
  { albumId: "low-tide-radio", at: "4 d ago" },
  { albumId: "northlight", at: "5 d ago" },
  { albumId: "receipts", at: "6 d ago" },
  { albumId: "static-bloom", at: "1 w ago" },
  { albumId: "kite-weather", at: "1 w ago" },
  { albumId: "rush-hour-lull", at: "1 w ago" },
  { albumId: "stowaway", at: "2 w ago" },
  { albumId: "half-light", at: "2 w ago" },
  { albumId: "margin-sketches", at: "3 w ago" },
];
