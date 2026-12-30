import {
  Cloud,
  Cpu,
  Database,
  Keyboard,
  Laptop,
  Mic,
  PcCase,
  Radio,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import {
  siApple,
  siArduino,
  siCachyos,
  siCelery,
  siClaudecode,
  siCloudflare,
  siCplusplus,
  siCss,
  siDart,
  siDocker,
  siExpo,
  siExpress,
  siFastapi,
  siFigma,
  siFirebase,
  siFlutter,
  siGhostty,
  siGit,
  siGithub,
  siGithubactions,
  siGo,
  siGooglecloud,
  siHtml5,
  siHyprland,
  siJavascript,
  siLaravel,
  siLinux,
  siMongodb,
  siMysql,
  siNextdotjs,
  siNodedotjs,
  siObsidian,
  siOpencode,
  siOpencv,
  siPhp,
  siPostgresql,
  siPython,
  siRaycast,
  siReact,
  siRedis,
  siSqlalchemy,
  siTailwindcss,
  siTypescript,
  siVercel,
  type SimpleIcon,
} from "simple-icons";
import type { TechIconKey } from "@/lib/data/about";

/* Only compact, recognizable icon marks (no wide wordmarks). */
const SIMPLE_ICON_MAP: Partial<Record<TechIconKey, SimpleIcon>> = {
  typescript: siTypescript,
  javascript: siJavascript,
  dart: siDart,
  python: siPython,
  php: siPhp,
  cplusplus: siCplusplus,
  go: siGo,
  html5: siHtml5,
  css: siCss,
  nextjs: siNextdotjs,
  react: siReact,
  reactnative: siReact,
  flutter: siFlutter,
  expo: siExpo,
  tailwindcss: siTailwindcss,
  figma: siFigma,
  nodejs: siNodedotjs,
  express: siExpress,
  laravel: siLaravel,
  fastapi: siFastapi,
  celery: siCelery,
  sqlalchemy: siSqlalchemy,
  opencv: siOpencv,
  postgresql: siPostgresql,
  mysql: siMysql,
  mongodb: siMongodb,
  firebase: siFirebase,
  redis: siRedis,
  arduino: siArduino,
  docker: siDocker,
  cloudflare: siCloudflare,
  gcp: siGooglecloud,
  macos: siApple,
  cachyos: siCachyos,
  hyprland: siHyprland,
  linux: siLinux,
  git: siGit,
  github: siGithub,
  githubactions: siGithubactions,
  ghostty: siGhostty,
  obsidian: siObsidian,
  raycast: siRaycast,
  vercel: siVercel,
  claudecode: siClaudecode,
  opencode: siOpencode,
};

/* Mid-luminance overrides so colored marks remain legible on both dark & light pills. */
const BRAND_HEX_OVERRIDE: Partial<Record<TechIconKey, string>> = {
  postgresql: "#4A86C8",
  react: "#1BA1CC",
  reactnative: "#1BA1CC",
  nodejs: "#4F9B43",
  javascript: "#D4A71C",
  linux: "#D69E0E",
  cachyos: "#00AA88",
  hyprland: "#58E1FF",
  ghostty: "#4F6DF5",
  docker: "#2496ED",
  mysql: "#3B7FA8",
  laravel: "#E84B3C",
  fastapi: "#009688",
  cloudflare: "#F38020",
  firebase: "#E55320",
  codex: "#8B949E",
};

const LUCIDE_FALLBACK_MAP: Partial<Record<TechIconKey, LucideIcon>> = {
  sql: Database,
  websocket: Radio,
  aws: Cloud,
  oracle: Cloud,
  laptop: Laptop,
  keyboard: Keyboard,
  desktop: Cpu,
  "pc-case": PcCase,
  samsung: Smartphone,
  mic: Mic,
};

// OpenAI's official 2025 monochrome ChatGPT blossom mark.
const CHATGPT_PATH = "M304.246 295.411V249.828C304.246 245.989 305.687 243.109 309.044 241.191L400.692 188.412C413.167 181.215 428.042 177.858 443.394 177.858C500.971 177.858 537.44 222.482 537.44 269.982C537.44 273.34 537.44 277.179 536.959 281.018L441.954 225.358C436.197 222 430.437 222 424.68 225.358L304.246 295.411ZM518.245 472.945V364.024C518.245 357.304 515.364 352.507 509.608 349.149L389.174 279.096L428.519 256.543C431.877 254.626 434.757 254.626 438.115 256.543L529.762 309.323C556.154 324.679 573.905 357.304 573.905 388.971C573.905 425.436 552.315 459.024 518.245 472.941V472.945ZM275.937 376.982L236.592 353.952C233.235 352.034 231.794 349.154 231.794 345.315V239.756C231.794 188.416 271.139 149.548 324.4 149.548C344.555 149.548 363.264 156.268 379.102 168.262L284.578 222.964C278.822 226.321 275.942 231.119 275.942 237.838V376.986L275.937 376.982ZM360.626 425.922L304.246 394.255V327.083L360.626 295.416L417.002 327.083V394.255L360.626 425.922ZM396.852 571.789C376.698 571.789 357.989 565.07 342.151 553.075L436.674 498.374C442.431 495.017 445.311 490.219 445.311 483.499V344.352L485.138 367.382C488.495 369.299 489.936 372.179 489.936 376.018V481.577C489.936 532.917 450.109 571.785 396.852 571.785V571.789ZM283.134 464.79L191.486 412.01C165.094 396.654 147.343 364.029 147.343 332.362C147.343 295.416 169.415 262.309 203.48 248.393V357.791C203.48 364.51 206.361 369.308 212.117 372.665L332.074 442.237L292.729 464.79C289.372 466.707 286.491 466.707 283.134 464.79ZM277.859 543.48C223.639 543.48 183.813 502.695 183.813 452.314C183.813 448.475 184.294 444.636 184.771 440.797L279.295 495.498C285.051 498.856 290.812 498.856 296.568 495.498L417.002 425.927V471.509C417.002 475.349 415.562 478.229 412.204 480.146L320.557 532.926C308.081 540.122 293.206 543.48 277.854 543.48H277.859ZM396.852 600.576C454.911 600.576 503.37 559.313 514.41 504.612C568.149 490.696 602.696 440.315 602.696 388.976C602.696 355.387 588.303 322.762 562.392 299.25C564.791 289.173 566.231 279.096 566.231 269.024C566.231 200.411 510.571 149.067 446.274 149.067C433.322 149.067 420.846 150.984 408.37 155.305C386.775 134.192 357.026 120.758 324.4 120.758C266.342 120.758 217.883 162.02 206.843 216.721C153.104 230.637 118.557 281.018 118.557 332.357C118.557 365.946 132.95 398.571 158.861 422.083C156.462 432.16 155.022 442.237 155.022 452.309C155.022 520.922 210.682 572.266 274.978 572.266C287.931 572.266 300.407 570.349 312.883 566.028C334.473 587.141 364.222 600.576 396.852 600.576Z";


export function getBrandHex(iconKey: TechIconKey, fallback?: string): string | undefined {
  if (BRAND_HEX_OVERRIDE[iconKey]) return BRAND_HEX_OVERRIDE[iconKey];
  const si = SIMPLE_ICON_MAP[iconKey];
  if (si && si.hex !== "000000" && si.hex !== "010101" && si.hex !== "181717") {
    return `#${si.hex}`;
  }
  return fallback;
}

export function TechIcon({
  iconKey,
  size = 14,
  colored = false,
  color,
  className = "",
}: {
  iconKey: TechIconKey;
  size?: number;
  colored?: boolean;
  color?: string;
  className?: string;
}) {
  const si = SIMPLE_ICON_MAP[iconKey];
  if (si) {
    const resolvedFill = color
      ? color
      : colored
        ? getBrandHex(iconKey) ?? "currentColor"
        : "currentColor";

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={resolvedFill}
        className={className}
        aria-hidden="true"
      >
        <path d={si.path} />
      </svg>
    );
  }

  if (iconKey === "codex") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 721 721"
        fill={color ?? (colored ? getBrandHex(iconKey) ?? "currentColor" : "currentColor")}
        className={className}
        aria-hidden="true"
      >
        <path d={CHATGPT_PATH} />
      </svg>
    );
  }

  const Fallback = LUCIDE_FALLBACK_MAP[iconKey] ?? Database;
  return (
    <Fallback
      width={size}
      height={size}
      strokeWidth={2.1}
      color={color ?? (colored ? undefined : "currentColor")}
      className={className}
      aria-hidden="true"
    />
  );
}
