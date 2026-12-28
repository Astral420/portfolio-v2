/**
 * Generated SVG artwork for the /music listening wall. Colors are
 * intentionally fixed (not CSS variables) - cover art stays the same in both
 * themes, just like real album art. All compositions are 1:1 (400x400) and
 * scale to any tile size via object-fit style behavior (width/height 100%).
 *
 * Palettes come from the album data so the ten geometry templates can render
 * twenty-five distinct records.
 */
import { albumById, type Album, type Artist, type CoverPalette } from "@/lib/data/music";

type P = { id: string; p: CoverPalette };

export function CoverArt({ album }: { album: Album }) {
  const p = { id: album.id, p: album.palette };
  switch (album.kind) {
    case "vinyl":
      return <VinylCover {...p} />;
    case "horizon":
      return <HorizonCover {...p} />;
    case "prism":
      return <PrismCover {...p} />;
    case "waves":
      return <WavesCover {...p} />;
    case "grid":
      return <GridCover {...p} />;
    case "beams":
      return <BeamsCover {...p} />;
    case "cassette":
      return <CassetteCover {...p} />;
    case "aurora":
      return <AuroraCover {...p} />;
    case "ridges":
      return <RidgesCover {...p} />;
    case "orbit":
      return <OrbitCover {...p} />;
  }
}

/**
 * Playlist cover: a 2x2 mosaic of the playlist's four seed albums, the way
 * Spotify renders mixtape artwork. Cells crop their album art to fill.
 */
export function PlaylistArt({ playlist }: { playlist: { albumIds: readonly string[] } }) {
  const covers = playlist.albumIds
    .map((id) => albumById(id))
    .filter((a): a is Album => Boolean(a));
  return (
    <div className="pl-mosaic">
      {covers.map((album) => (
        <div className="pl-cell" key={album.id}>
          <CoverArt album={album} />
        </div>
      ))}
    </div>
  );
}

export function ArtistArt({ artist }: { artist: Artist }) {
  const p = { id: `ar-${artist.id}`, p: artist.palette };
  switch (artist.avatar) {
    case "monogram":
      return <MonogramArt {...p} name={artist.name} />;
    case "burst":
      return <BurstArt {...p} />;
    case "rings":
      return <RingsArt {...p} />;
    case "peaks":
      return <PeaksArt {...p} />;
    case "disc":
      return <DiscArt {...p} />;
    case "stripes":
      return <StripesArt {...p} />;
  }
}

function VinylCover({ id, p }: P) {
  const g = `${id}-v`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="200" cy="208" r="148" fill={p[3]} />
      {[136, 122, 108, 94, 80].map((r, i) => (
        <circle key={r} cx="200" cy="208" r={r} fill="none" stroke={p[2]} strokeOpacity={0.12 + i * 0.02} strokeWidth="1.2" />
      ))}
      <ellipse cx="152" cy="146" rx="62" ry="24" fill="#ffffff" opacity="0.09" transform="rotate(-28 152 146)" />
      <circle cx="200" cy="208" r="54" fill={p[2]} />
      <circle cx="200" cy="208" r="54" fill="none" stroke={p[3]} strokeOpacity="0.3" strokeWidth="2" />
      <circle cx="200" cy="208" r="7" fill={p[3]} />
    </svg>
  );
}

function HorizonCover({ id, p }: P) {
  const g = `${id}-sky`;
  const s = `${id}-sun`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
        <linearGradient id={s} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[2]} />
          <stop offset="100%" stopColor={p[3]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {[
        [46, 70],
        [92, 122],
        [330, 80],
        [356, 150],
        [300, 40],
        [62, 178],
        [140, 58],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2" fill={p[2]} opacity="0.55" />
      ))}
      <circle cx="200" cy="268" r="118" fill={`url(#${s})`} />
      {[
        [292, 7],
        [312, 10],
        [334, 13],
        [358, 16],
      ].map(([y, h]) => (
        <rect key={y} x="0" y={y} width="400" height={h} fill={p[0]} />
      ))}
    </svg>
  );
}

function PrismCover({ id, p }: P) {
  const g = `${id}-p`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="200" cy="206" r="122" fill="#f6f4ec" opacity="0.45" />
      <polygon points="200,80 110,320 290,320" fill={p[2]} opacity="0.9" />
      <polygon points="90,320 165,120 240,320" fill={p[3]} opacity="0.55" />
      <polygon points="150,320 245,105 340,320" fill="#f6f4ec" opacity="0.55" />
      <rect x="40" y="336" width="320" height="3" rx="1.5" fill={p[3]} opacity="0.7" />
    </svg>
  );
}

function WavesCover({ id, p }: P) {
  const g = `${id}-w`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="308" cy="86" r="24" fill={p[2]} opacity="0.92" />
      <path d="M0 292 C 70 272 130 312 200 292 S 330 272 400 292 L 400 400 L 0 400 Z" fill={p[3]} opacity="0.45" />
      <path d="M0 322 C 80 300 140 344 210 322 S 340 302 400 322 L 400 400 L 0 400 Z" fill={p[3]} opacity="0.6" />
      <path d="M0 352 C 90 332 150 372 220 352 S 350 334 400 352 L 400 400 L 0 400 Z" fill={p[3]} opacity="0.75" />
      <path d="M0 380 C 100 362 160 396 230 380 S 360 366 400 380 L 400 400 L 0 400 Z" fill={p[2]} opacity="0.8" />
      {[
        [120, 306],
        [230, 318],
        [320, 296],
        [170, 344],
        [300, 336],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" fill="#ffffff" opacity="0.4" />
      ))}
    </svg>
  );
}

function GridCover({ id, p }: P) {
  const g = `${id}-g`;
  const dots = [];
  for (let r = 0; r < 12; r++) {
    for (let c = 0; c < 12; c++) {
      const radius = Math.max(1, 6.5 - (c + r) * 0.32);
      const opacity = Math.max(0.16, 0.9 - (c + r) * 0.05);
      const accent = (c * 7 + r * 3) % 17 === 0;
      dots.push(
        <circle
          key={`${r}-${c}`}
          cx={26 + c * 32}
          cy={26 + r * 32}
          r={radius}
          fill={accent ? p[3] : p[2]}
          opacity={opacity}
        />
      );
    }
  }
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {dots}
    </svg>
  );
}

function BeamsCover({ id, p }: P) {
  const g = `${id}-b`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <g transform="rotate(-24 200 200)">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <rect key={i} x="-120" y={i * 56 - 60} width="640" height="26" fill={p[2]} opacity="0.28" />
        ))}
      </g>
      <circle cx="298" cy="112" r="56" fill={p[2]} />
      <circle cx="298" cy="112" r="40" fill={p[3]} />
    </svg>
  );
}

function CassetteCover({ id, p }: P) {
  const g = `${id}-c`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <rect x="66" y="128" width="268" height="156" rx="18" fill={p[0]} stroke={p[2]} strokeWidth="2" />
      <rect x="106" y="148" width="188" height="64" rx="32" fill={p[1]} stroke={p[2]} strokeOpacity="0.7" strokeWidth="1.5" />
      <circle cx="160" cy="180" r="17" fill={p[0]} stroke={p[2]} strokeWidth="1.5" />
      <circle cx="160" cy="180" r="7" fill={p[2]} opacity="0.85" />
      <circle cx="240" cy="180" r="17" fill={p[0]} stroke={p[2]} strokeWidth="1.5" />
      <circle cx="240" cy="180" r="7" fill={p[2]} opacity="0.85" />
      <rect x="106" y="224" width="188" height="34" rx="8" fill={p[2]} opacity="0.92" />
      <rect x="120" y="234" width="92" height="6" rx="3" fill={p[0]} />
      <rect x="120" y="246" width="60" height="5" rx="2.5" fill={p[0]} opacity="0.7" />
      {[
        [82, 144],
        [318, 144],
        [82, 268],
        [318, 268],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3.5" fill={p[2]} opacity="0.6" />
      ))}
    </svg>
  );
}

function AuroraCover({ id, p }: P) {
  const g = `${id}-a`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {[
        [40, 60],
        [80, 130],
        [150, 44],
        [250, 90],
        [340, 60],
        [370, 140],
        [60, 210],
        [200, 70],
        [310, 170],
      ].map(([x, y], i) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={i % 3 === 0 ? 2.2 : 1.5} fill="#ffffff" opacity={0.4 + (i % 4) * 0.12} />
      ))}
      <path d="M110 30 C 90 130 150 210 105 370" stroke={p[2]} strokeWidth="30" opacity="0.2" fill="none" strokeLinecap="round" />
      <path d="M110 30 C 90 130 150 210 105 370" stroke={p[2]} strokeWidth="7" opacity="0.55" fill="none" strokeLinecap="round" />
      <path d="M195 20 C 175 140 240 220 190 380" stroke={p[3]} strokeWidth="26" opacity="0.22" fill="none" strokeLinecap="round" />
      <path d="M195 20 C 175 140 240 220 190 380" stroke={p[3]} strokeWidth="6" opacity="0.5" fill="none" strokeLinecap="round" />
      <path d="M285 40 C 265 130 320 230 275 370" stroke={p[2]} strokeWidth="30" opacity="0.16" fill="none" strokeLinecap="round" />
      <path d="M285 40 C 265 130 320 230 275 370" stroke={p[2]} strokeWidth="6" opacity="0.4" fill="none" strokeLinecap="round" />
      <path d="M0 400 L90 320 L170 400 Z" fill="rgb(5 10 16 / 0.7)" />
      <path d="M120 400 L230 300 L340 400 Z" fill="rgb(5 10 16 / 0.85)" />
      <path d="M300 400 L360 340 L400 400 Z" fill="rgb(5 10 16 / 0.7)" />
    </svg>
  );
}

function RidgesCover({ id, p }: P) {
  const g = `${id}-r`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="84" cy="92" r="34" fill={p[2]} />
      <path d="M-20 400 L120 168 L270 400 Z" fill={p[3]} opacity="0.45" />
      <path d="M140 400 L282 138 L430 400 Z" fill={p[3]} opacity="0.72" />
      <path d="M282 138 L258 190 L306 190 Z" fill="#f4f1e8" opacity="0.9" />
      <path d="M30 400 L205 238 L380 400 Z" fill="rgb(20 26 38 / 0.9)" />
    </svg>
  );
}

function OrbitCover({ id, p }: P) {
  const g = `${id}-o`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id={g} cx="0.5" cy="0.5" r="0.75">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </radialGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {[
        [50, 52],
        [350, 84],
        [330, 330],
        [66, 318],
        [200, 26],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="#ffffff" opacity="0.45" />
      ))}
      <circle cx="200" cy="200" r="110" fill={p[2]} opacity="0.12" />
      <circle cx="200" cy="200" r="86" fill={p[2]} opacity="0.25" />
      <circle cx="200" cy="200" r="58" fill={p[2]} opacity="0.95" />
      <circle cx="200" cy="200" r="58" fill="none" stroke={p[3]} strokeOpacity="0.5" strokeWidth="1.5" />
      <g fill="none" stroke={p[3]}>
        <ellipse cx="200" cy="200" rx="168" ry="62" strokeOpacity="0.35" transform="rotate(-16 200 200)" />
        <ellipse cx="200" cy="200" rx="150" ry="92" strokeOpacity="0.28" transform="rotate(14 200 200)" />
        <circle cx="200" cy="200" r="132" strokeOpacity="0.18" />
      </g>
      {[
        [352, 148],
        [66, 258],
        [330, 272],
        [118, 84],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill={p[2]} />
      ))}
      <circle cx="352" cy="148" r="5" fill={p[3]} />
    </svg>
  );
}

/* --- artist avatar art ------------------------------------------------ */

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function MonogramArt({ id, p, name }: P & { name: string }) {
  const g = `${id}-m`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="200" cy="168" r="92" fill="none" stroke={p[2]} strokeOpacity="0.35" strokeWidth="10" />
      <text
        x="200"
        y="212"
        textAnchor="middle"
        fill={p[2]}
        fontSize="110"
        fontWeight="700"
        fontFamily="inherit"
        letterSpacing="2"
      >
        {initials(name)}
      </text>
      <rect x="140" y="268" width="120" height="6" rx="3" fill={p[2]} opacity="0.6" />
    </svg>
  );
}

function BurstArt({ id, p }: P) {
  const g = `${id}-bu`;
  const rays = [];
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    rays.push(
      <line
        key={i}
        x1={200 + Math.cos(a) * 70}
        y1={200 + Math.sin(a) * 70}
        x2={200 + Math.cos(a) * 190}
        y2={200 + Math.sin(a) * 190}
        stroke={i % 2 ? p[3] : p[2]}
        strokeWidth="10"
        strokeLinecap="round"
        opacity={i % 2 ? 0.5 : 0.8}
      />
    );
  }
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {rays}
      <circle cx="200" cy="200" r="44" fill={p[2]} />
      <circle cx="200" cy="200" r="44" fill="none" stroke={p[3]} strokeWidth="4" opacity="0.7" />
    </svg>
  );
}

function RingsArt({ id, p }: P) {
  const g = `${id}-ri`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      {[150, 118, 86, 54].map((r, i) => (
        <circle
          key={r}
          cx="200"
          cy="200"
          r={r}
          fill="none"
          stroke={i % 2 ? p[3] : p[2]}
          strokeWidth="12"
          opacity={0.35 + i * 0.15}
        />
      ))}
      <circle cx="200" cy="200" r="20" fill={p[2]} />
    </svg>
  );
}

function PeaksArt({ id, p }: P) {
  const g = `${id}-pe`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="300" cy="96" r="36" fill={p[2]} />
      <path d="M-20 400 L110 170 L240 400 Z" fill={p[3]} opacity="0.4" />
      <path d="M150 400 L280 130 L420 400 Z" fill={p[3]} opacity="0.7" />
      <path d="M40 400 L200 240 L370 400 Z" fill="rgb(10 14 22 / 0.85)" />
    </svg>
  );
}

function DiscArt({ id, p }: P) {
  const g = `${id}-di`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <circle cx="200" cy="200" r="140" fill={p[3]} />
      {[124, 106, 88, 70].map((r) => (
        <circle key={r} cx="200" cy="200" r={r} fill="none" stroke={p[2]} strokeOpacity="0.3" strokeWidth="1.4" />
      ))}
      <circle cx="200" cy="200" r="46" fill={p[2]} />
      <circle cx="200" cy="200" r="9" fill={p[3]} />
    </svg>
  );
}

function StripesArt({ id, p }: P) {
  const g = `${id}-st`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={p[0]} />
          <stop offset="100%" stopColor={p[1]} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${g})`} />
      <g transform="rotate(-24 200 200)">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x="-120" y={i * 68 - 40} width="640" height="30" fill={i % 2 ? p[3] : p[2]} opacity="0.45" />
        ))}
      </g>
      <circle cx="292" cy="120" r="46" fill={p[2]} />
    </svg>
  );
}
