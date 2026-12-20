import {
  Cloud,
  Cpu,
  Database,
  Keyboard,
  Laptop,
  Mic,
  Radio,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import {
  siApple,
  siArduino,
  siCelery,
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
  siGooglecloud,
  siHtml5,
  siJavascript,
  siLaravel,
  siLinux,
  siMongodb,
  siMysql,
  siNextdotjs,
  siNodedotjs,
  siObsidian,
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
import type { TechIconKey } from "@/lib/about";

/* Only compact, recognizable icon marks (no wide wordmarks). */
const SIMPLE_ICON_MAP: Partial<Record<TechIconKey, SimpleIcon>> = {
  typescript: siTypescript,
  javascript: siJavascript,
  dart: siDart,
  python: siPython,
  php: siPhp,
  cplusplus: siCplusplus,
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
  linux: siLinux,
  git: siGit,
  github: siGithub,
  githubactions: siGithubactions,
  ghostty: siGhostty,
  obsidian: siObsidian,
  raycast: siRaycast,
  vercel: siVercel,
};

/* Mid-luminance overrides so colored marks remain legible on both dark & light pills. */
const BRAND_HEX_OVERRIDE: Partial<Record<TechIconKey, string>> = {
  postgresql: "#4A86C8",
  react: "#1BA1CC",
  reactnative: "#1BA1CC",
  nodejs: "#4F9B43",
  javascript: "#D4A71C",
  linux: "#D69E0E",
  ghostty: "#4F6DF5",
  docker: "#2496ED",
  mysql: "#3B7FA8",
  laravel: "#E84B3C",
  fastapi: "#009688",
  cloudflare: "#F38020",
  firebase: "#E55320",
};

const LUCIDE_FALLBACK_MAP: Partial<Record<TechIconKey, LucideIcon>> = {
  sql: Database,
  websocket: Radio,
  aws: Cloud,
  oracle: Cloud,
  laptop: Laptop,
  keyboard: Keyboard,
  desktop: Cpu,
  samsung: Smartphone,
  mic: Mic,
};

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
