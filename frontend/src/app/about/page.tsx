import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowRight, ArrowUpRight, FileText, FolderOpen, Mail } from "lucide-react";
import { siGithub } from "simple-icons";
import { NavPill } from "@/components/layout/nav-pill";
import { ProjectMock } from "@/components/projects/mocks";
import { TechIcon, getBrandHex } from "@/components/ui/tech-icon";
import { HoverCard, SpecsHoverContent } from "@/components/ui/hover-card";
import { AboutContributionsStat } from "@/components/about/about-contributions-stat";
import { AboutHashStat } from "@/components/about/about-stat-link";
import {
  ABOUT_LINKS,
  ABOUT_PROFILE,
  ABOUT_STATS,
  EXPERIENCE,
  HACKATHONS,
  TECH_STACK,
  type AboutLink,
  type StackItem,
} from "@/lib/data/about";
import { projects } from "@/lib/data/projects";

export const metadata: Metadata = {
  title: `About - ${ABOUT_PROFILE.name}`,
  description: `Background, experience, hackathons, and full tech stack of ${ABOUT_PROFILE.name}.`,
};

const STACK_CATEGORIES: StackItem["category"][] = [
  "Languages",
  "Frontend",
  "Backend & Data",
  "Infra & Tools",
  "Hardware",
];

function BrandSocialIcon({ id }: { id: AboutLink["id"] }) {
  if (id === "github") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={siGithub.path} />
      </svg>
    );
  }
  if (id === "cv") {
    return <FileText strokeWidth={2.1} aria-hidden="true" />;
  }
  if (id === "linkedin") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0Z" />
      </svg>
    );
  }
  if (id === "email") {
    return <Mail strokeWidth={2.1} aria-hidden="true" />;
  }
  return <FolderOpen strokeWidth={2.1} aria-hidden="true" />;
}

export default function AboutPage() {
  return (
    <main className="about-page">
      <div className="about-hero-cavity">
        <NavPill floating />

        <section className="about-container about-hero rise-in" aria-label="Introduction">
          <div className="about-portrait">
            <Image
              src={ABOUT_PROFILE.photoSrc}
              alt={ABOUT_PROFILE.photoAlt}
              fill
              priority
              quality={95}
              sizes="(max-width: 767px) 220px, 288px"
              className="photo-card-img"
            />
            <div className="photo-card-filter" aria-hidden="true" />
            <div className="photo-card-scrim" aria-hidden="true" />
          </div>

          <div className="about-hero-copy">
            <h1 className="about-hero-title">{ABOUT_PROFILE.name}</h1>
            <p className="about-hero-meta">{ABOUT_PROFILE.eyebrow}</p>
            <p className="about-hero-bio">{ABOUT_PROFILE.bio}</p>

            <div className="about-social-row">
              {ABOUT_LINKS.map((link) =>
                link.external ? (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="about-social-link"
                  >
                    <BrandSocialIcon id={link.id} />
                    <span>{link.label}</span>
                    <ArrowUpRight width={12} height={12} aria-hidden="true" />
                  </a>
                ) : (
                  <Link key={link.id} href={link.href} className="about-social-link">
                    <BrandSocialIcon id={link.id} />
                    <span>{link.label}</span>
                    <ArrowUpRight width={12} height={12} aria-hidden="true" />
                  </Link>
                )
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Divided 3-column stats bar */}
      <section className="about-container" aria-label="Snapshot stats">
        <div className="about-stats rise-in">
          {ABOUT_STATS.map((stat) =>
            stat.label === "Contributions" ? (
              <AboutContributionsStat
                key={stat.label}
                href={stat.href}
                label={stat.label}
                detail={stat.detail}
                fallbackValue={stat.value}
              />
            ) : stat.href.startsWith("#") ? (
              <AboutHashStat
                key={stat.label}
                href={stat.href}
                value={stat.value}
                label={stat.label}
                detail={stat.detail}
                live={stat.live}
              />
            ) : (
              <Link key={stat.label} href={stat.href} className="about-stat-cell">
                <span className="about-stat-value">
                  {stat.value}
                  <ArrowUpRight strokeWidth={2.2} aria-hidden="true" />
                </span>
                <span className="about-stat-label">
                  {stat.live && <span className="about-live-dot" aria-hidden="true" />}
                  {stat.detail ?? stat.label}
                </span>
              </Link>
            )
          )}
        </div>
      </section>

      {/* Projects preview */}
      <section className="about-container about-section rise-in" aria-labelledby="about-projects">
        <div className="about-section-head">
          <h2 id="about-projects" className="about-section-title">
            Projects
          </h2>
          <Link href="/projects" className="about-outline-btn">
            <span>All {projects.length}</span>
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>

        <div className="about-projects-grid">
          {projects.slice(0, 3).map((project) => (
            <Link
              key={project.slug}
              href={`/projects/${project.slug}`}
              className="about-project-card"
            >
              <div className="about-project-cover" aria-hidden="true">
                <ProjectMock
                  slug={project.slug}
                  image={project.image}
                  alt={`${project.name} preview`}
                  sizes="(max-width: 767px) 100vw, 320px"
                />
              </div>
              <div className="about-project-body">
                <h3>{project.name}</h3>
                <p>{project.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Experience */}
      <section className="about-container about-section rise-in" aria-labelledby="about-experience">
        <div className="about-section-head">
          <h2 id="about-experience" className="about-section-title">
            Experience
          </h2>
        </div>

        <ul className="about-list">
          {EXPERIENCE.map((item) => (
            <li key={`${item.year}-${item.role}`}>
              {item.description ? (
                <details className="about-row about-row-disclosure">
                  <summary className="about-row-summary">
                    <span className="about-row-year">{item.year}</span>
                    <span className="about-row-main">
                      <span className="about-row-title">{item.role}</span>
                    </span>
                    <span className="about-row-org">{item.org}</span>
                  </summary>
                  <p className="about-row-description">{item.description}</p>
                </details>
              ) : (
                <div className="about-row">
                  <span className="about-row-year">{item.year}</span>
                  <div className="about-row-main">
                    <span className="about-row-title">{item.role}</span>
                  </div>
                  <span className="about-row-org">{item.org}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Hackathons */}
      <section className="about-container about-section rise-in" aria-labelledby="about-hackathons">
        <div className="about-section-head">
          <h2 id="about-hackathons" className="about-section-title">
            Hackathons
          </h2>
        </div>

        <ul className="about-list">
          {HACKATHONS.map((item) => (
            <li key={`${item.year}-${item.title}`}>
              {item.description ? (
                <details className="about-row about-row-disclosure">
                  <summary className="about-row-summary">
                    <span className="about-row-year">{item.year}</span>
                    <span className="about-row-main">
                      <span className="about-row-title-line">
                        <span className="about-row-title">{item.title}</span>
                        {item.award && <span className="about-award-pill">{item.award}</span>}
                      </span>
                    </span>
                    <span className="about-row-org">{item.org}</span>
                  </summary>
                  <p className="about-row-description">{item.description}</p>
                  {item.href && (
                    <Link href={item.href} className="about-row-disclosure-link">
                      View hackathon
                    </Link>
                  )}
                </details>
              ) : (
                <div className="about-row">
                  <span className="about-row-year">{item.year}</span>
                  <div className="about-row-main">
                    <div className="about-row-title-line">
                      {item.href ? (
                        <Link href={item.href} className="about-row-link">
                          {item.title}
                        </Link>
                      ) : (
                        <span className="about-row-title">{item.title}</span>
                      )}
                      {item.award && <span className="about-award-pill">{item.award}</span>}
                    </div>
                  </div>
                  <span className="about-row-org">{item.org}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Full Tech Stack */}
      <section className="about-container about-section rise-in" aria-labelledby="about-stack">
        <div className="about-section-head">
          <h2 id="about-stack" className="about-section-title">
            Tech Stack &amp; Setup
          </h2>
        </div>

        <div className="about-stack-groups">
          {STACK_CATEGORIES.map((category) => {
            const items = TECH_STACK.filter((s) => s.category === category);
            return (
              <div key={category} className="about-stack-group">
                <h3 className="about-stack-group-label">{category}</h3>
                <div className="about-pill-wrap">
                  {items.map((tech) => {
                    const brand = getBrandHex(tech.iconKey, tech.brandColor);
                    const pill = (
                      <span
                        className={`about-stack-pill${tech.specs ? " about-stack-pill-interactive" : ""}`}
                        style={
                          brand
                            ? ({ "--brand": brand } as CSSProperties)
                            : undefined
                        }
                      >
                        <span className="about-stack-pill-icon">
                          <TechIcon iconKey={tech.iconKey} size={15} colored />
                        </span>
                        <span className={tech.specs ? "stuff-item-interactive" : undefined}>
                          {tech.label}
                        </span>
                      </span>
                    );

                    if (tech.specs && tech.specs.length > 0) {
                      return (
                        <HoverCard
                          key={tech.label}
                          trigger={pill}
                          content={
                            <SpecsHoverContent
                              title={tech.specsTitle ?? tech.label}
                              specs={tech.specs}

                            />
                          }
                        />
                      );
                    }

                    return <span key={tech.label}>{pill}</span>;
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="about-footer">
        <div className="about-container about-footer-inner">
          <span className="about-footer-copy">{ABOUT_PROFILE.copyright}</span>
          <div className="about-footer-links">
            {ABOUT_LINKS.filter((l) => l.id !== "projects").map((link) => (
              <a
                key={link.id}
                href={link.href}
                target={link.external ? "_blank" : undefined}
                rel={link.external ? "noreferrer" : undefined}
                aria-label={link.label}
              >
                <BrandSocialIcon id={link.id} />
              </a>
            ))}
          </div>
        </div>
      </footer>
    </main>
  );
}
