import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { NavPill } from "@/components/layout/nav-pill";
import { ProjectMock } from "@/components/projects/mocks";
import { projects } from "@/lib/data/projects";

export const metadata: Metadata = {
  title: "My Projects - Roger Dy",
  description: "Real projects I built, with their stack and architecture decisions.",
};

export default function ProjectsPage() {
  return (
    <main className="mx-auto w-full max-w-[1100px] px-5 pb-24">
      <NavPill floating />

      <header className="rise-in mt-14 flex flex-col items-center gap-4 text-center">
        <h1 className="page-title">My Projects</h1>
        <p className="page-subtitle">
          Built, broken, rebuilt - the ones that survived, with their case studies.
        </p>
      </header>

      <div className="mt-14">
        {projects.map((p) => (
          <article key={p.slug} className="index-row rise-in">
            <div className="flex flex-col gap-4">
              <h2 className="text-[26px] font-semibold leading-tight" style={{ color: "var(--text-heading)" }}>
                {p.name}
              </h2>
              <p className="text-[15px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {p.description}
              </p>
              <div className="flex items-center gap-2 text-[13px]" style={{ color: "var(--text-muted)" }}>
                <CalendarDays width={14} height={14} aria-hidden="true" />
                {p.period}
                <span className="meta-dot">•</span>
                {p.readTime}
                <span className="meta-dot">•</span>
                {p.status}
              </div>
              <div className="flex flex-wrap gap-2">
                {p.tags.map((tag) => (
                  <span key={tag} className="chip">
                    {tag}
                  </span>
                ))}
              </div>
              <Link href={`/projects/${p.slug}`} className="read-link">
                Read
                <ArrowRight width={15} height={15} aria-hidden="true" />
              </Link>
            </div>

            <Link href={`/projects/${p.slug}`} className="mock-panel bento-link block" aria-label={`${p.name} case study`}>
              <ProjectMock
                slug={p.slug}
                image={p.image}
                alt={`${p.name} screenshot`}
                sizes="(max-width: 899px) 100vw, 480px"
              />
            </Link>
          </article>
        ))}
      </div>
    </main>
  );
}
