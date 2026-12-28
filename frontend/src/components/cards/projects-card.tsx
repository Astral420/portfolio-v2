"use client";

import Link from "next/link";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { animate } from "framer-motion";
import { ArrowUpRight, FolderOpen } from "lucide-react";
import { SectionLabel } from "@/components/ui/section-label";
import { ProjectMock } from "@/components/projects/mocks";
import { MAX_FEATURED_PROJECTS, getFeaturedProjects } from "@/lib/data/projects";
import { useDevState } from "@/lib/state/dev-store";
import { useNavigationMotion } from "@/components/layout/motion-provider";
import {
  HOME_COLLAGE_DURATION,
  HOME_COLLAGE_EASE,
  HOME_COLLAGE_STEP,
} from "@/lib/utils/motion";

const MAX_TILT = 6;

type CollageItem = {
  slug: string;
  href: string;
  name: string;
  tagline: string;
  status: string;
  mockSlug: string;
};

function ProjectTile({
  project,
  index,
  isHero,
}: {
  project: CollageItem;
  index: number;
  isHero: boolean;
}) {
  function tiltMove(e: ReactPointerEvent<HTMLAnchorElement>) {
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

  function tiltLeave(e: ReactPointerEvent<HTMLAnchorElement>) {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--gx", "50%");
    el.style.setProperty("--gy", "50%");
  }

  return (
    <Link
      href={project.href}
      data-slot={`p${index + 1}`}
      className={isHero ? "project-tile project-tile-hero" : "project-tile project-tile-card"}
      style={
        {
          "--rx": "0deg",
          "--ry": "0deg",
          "--gx": "50%",
          "--gy": "50%",
        } as CSSProperties
      }
      onPointerMove={tiltMove}
      onPointerLeave={tiltLeave}
      onPointerCancel={tiltLeave}
      aria-label={`Open ${project.name} case study`}
    >
      <div className="project-tile-head">
        {index === 0 ? (
          <SectionLabel icon={FolderOpen} className="stage-label">
            Projects
          </SectionLabel>
        ) : (
          <span className="project-tile-status">{project.status}</span>
        )}
        <span className="project-tile-arrow" aria-hidden="true">
          <ArrowUpRight strokeWidth={2.3} />
        </span>
      </div>

      <div className="project-tile-art" aria-hidden="true">
        <ProjectMock
          slug={project.mockSlug}
          sizes={isHero ? "(max-width: 1023px) 100vw, 32vw" : "(max-width: 1023px) 100vw, 22vw"}
          priority={isHero}
          loading="eager"
          compact
        />
      </div>

      <div className="project-tile-meta">
        <h3>{project.name}</h3>
        <p>{project.tagline}</p>
      </div>

      <div className="project-tile-glare" aria-hidden="true" />
    </Link>
  );
}

/**
 * Unified 6-column center bento grid containing:
 *  - PhotoCard anchored top-left (right next to About Me, below the nav bar)
 *  - Up to 5 featured project tiles (never a wide horizontal banner takeover)
 *  - Compact Now Playing card anchored bottom-right
 *
 * On narrow viewports (<= 1023px), CSS hides project tiles past the first so
 * only 1 featured project appears in the mobile feed.
 */
export function ProjectsCard({
  photo,
  nowPlaying,
}: {
  photo: ReactNode;
  nowPlaying: ReactNode;
}) {
  const dev = useDevState();
  const gridRef = useRef<HTMLElement | null>(null);
  const { animationsEnabled, transitionKind, transitionId } =
    useNavigationMotion();

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !animationsEnabled || transitionKind !== "sub-to-home") return;

    const tiles = Array.from(grid.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement
    );
    const controls = tiles.map((tile, idx) =>
      animate(
        tile,
        { opacity: [0, 1] },
        {
          duration: HOME_COLLAGE_DURATION,
          delay: (idx + 1) * HOME_COLLAGE_STEP,
          ease: HOME_COLLAGE_EASE,
        }
      )
    );

    return () => {
      controls.forEach((c) => c.stop());
      tiles.forEach((tile) => {
        tile.style.opacity = "";
      });
    };
  }, [animationsEnabled, transitionKind, transitionId]);

  const featured = useMemo<CollageItem[]>(() => {
    const builtIn = getFeaturedProjects()
      .filter((p) => !dev.hiddenProjectSlugs.includes(p.slug))
      .map((p) => ({
        slug: p.slug,
        href: `/projects/${p.slug}`,
        name: p.name,
        tagline: p.tagline,
        status: p.status,
        mockSlug: p.slug,
      }));

    const custom = dev.customProjects.map((p) => ({
      slug: p.slug,
      href: "/projects",
      name: p.name,
      tagline: p.tagline,
      status: p.status,
      mockSlug: p.mockVariant,
    }));

    return [...builtIn, ...custom].slice(0, MAX_FEATURED_PROJECTS);
  }, [dev.hiddenProjectSlugs, dev.customProjects]);

  const count = featured.length;

  return (
    <section
      ref={gridRef}
      className="center-bento rise-in"
      data-count={count}
      aria-label="Photo, featured projects, and now playing"
    >
      <div className="center-photo-slot">{photo}</div>

      {count === 0 ? (
        <div className="bento-card project-empty-slot">
          <SectionLabel icon={FolderOpen}>Projects</SectionLabel>
          <p className="text-[13px]" style={{ color: "var(--text-muted)" }}>
            No featured projects yet. Add one from the Dev tool.
          </p>
        </div>
      ) : (
        featured.map((project, index) => (
          <ProjectTile
            key={project.slug}
            project={project}
            index={index}
            isHero={index === 0}
          />
        ))
      )}

      <div className="center-np-slot">{nowPlaying}</div>
    </section>
  );
}
