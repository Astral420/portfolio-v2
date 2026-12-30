import type { CSSProperties } from "react";
import Image from "next/image";
import { ProjectHeroDiagram, hasHeroDiagram } from "@/components/projects/diagrams";

/**
 * Real project screenshots from portfolio-v1 mapped by slug, rendered via next/image
 * so the home bento collage, projects index, and About preview stay sharp and theme-framed.
 * Projects with a theme-aware SVG hero diagram in `diagrams.tsx` render it inline instead
 * so the diagram adapts to light/dark themes everywhere it appears.
 */
const PROJECT_IMAGES: Record<
  string,
  { src: string; alt: string; fit?: "cover" | "contain"; aspectRatio?: string; bg?: string }
> = {
  "ryzenhv-docker-reliability": {
    src: "/projects/ryzenhv-architecture.svg",
    alt: "RyzenHV Docker Desktop integration architecture diagram",
  },
  "portfolio-v2": {
    src: "/projects/portfolio-v2.jpg",
    alt: "Portfolio v2 bento home interface with live message board, now-playing card, and GitHub contributions graph",
    fit: "contain",
    aspectRatio: "1920 / 873",
    bg: "#171718",
  },
  knocksense: {
    src: "/projects/knocksense.webp",
    alt: "KnockSense faculty monitoring and RFID smart lock interface",
  },
  cardflow: {
    src: "/projects/cardflow.webp",
    alt: "CardFlow automated trading card scan processing interface",
  },
  jobswipe: {
    src: "/projects/jobswipe.webp",
    alt: "JobSwipe mobile job matching and messaging interface",
  },
  servify: {
    src: "/projects/servify.png",
    alt: "Servify service marketplace interface",
  },
};

export function ProjectMock({
  slug,
  image,
  alt,
  sizes = "(max-width: 1023px) 100vw, 420px",
  priority = false,
  loading,
  compact = false,
}: {
  slug: string;
  image?: string;
  alt?: string;
  sizes?: string;
  priority?: boolean;
  loading?: "eager" | "lazy";
  compact?: boolean;
}) {
  if (hasHeroDiagram(slug)) {
    return (
      <div className={`project-shot-frame project-shot-diagram${compact ? " project-shot-diagram-compact" : ""}`}>
        <ProjectHeroDiagram slug={slug} variant={compact ? "compact" : "full"} />
      </div>
    );
  }

  const mapped = PROJECT_IMAGES[slug];
  const src = image || mapped?.src;
  const resolvedAlt = alt || mapped?.alt || `${slug} preview screenshot`;

  if (!src) {
    return (
      <div className="project-shot-frame project-shot-empty" aria-hidden="true">
        <span>Preview unavailable</span>
      </div>
    );
  }

  const isContain = mapped?.fit === "contain";
  const frameStyle =
    isContain && (mapped?.aspectRatio || mapped?.bg)
      ? ({
          ...(mapped.bg ? { background: mapped.bg } : {}),
          ...(mapped.aspectRatio ? { "--shot-aspect": mapped.aspectRatio } : {}),
        } as CSSProperties)
      : undefined;
  const imgClass = src.endsWith(".svg")
    ? "project-shot-img project-shot-img-contain"
    : isContain
      ? "project-shot-img project-shot-img-contain-tight"
      : "project-shot-img";

  return (
    <div
      className={`project-shot-frame${isContain ? " project-shot-frame-contain" : ""}`}
      style={frameStyle}
    >
      <Image
        src={src}
        alt={resolvedAlt}
        fill
        priority={priority}
        loading={priority ? undefined : loading}
        quality={90}
        sizes={sizes}
        className={imgClass}
      />
    </div>
  );
}
