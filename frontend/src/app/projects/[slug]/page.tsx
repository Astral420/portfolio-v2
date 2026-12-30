import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, CalendarDays, ChevronDown, FolderGit2 } from "lucide-react";
import { NavPill } from "@/components/layout/nav-pill";
import { CaseToc } from "@/components/projects/case-toc";
import {
  IllustrationDiagram,
  ProjectDiagram,
  ProjectHeroDiagram,
  hasHeroDiagram,
  hasProjectDiagram,
} from "@/components/projects/diagrams";
import { ProjectMock } from "@/components/projects/mocks";
import { getProject, projects, tocFor } from "@/lib/data/projects";

export const instant = false;

const INLINE_LINK_RE = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

function renderInlineLinks(text: string): ReactNode {
  const parts: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_LINK_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }
    const [, label, url] = match;
    parts.push(
      <a key={`${url}-${start}`} href={url} target="_blank" rel="noreferrer">
        {label}
      </a>
    );
    lastIndex = start + match[0].length;
  }

  if (lastIndex === 0) return text;
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function generateStaticParams() {
  return projects.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) return { title: "Not found - Roger Dy" };
  return {
    title: `${project.name} - Roger Dy`,
    description: project.tagline,
  };
}

export default async function CaseStudyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) notFound();

  const toc = tocFor(project);
  const showDiagram = Boolean(project.hasDiagram && hasProjectDiagram(project.slug));

  return (
    <main className="mx-auto w-full max-w-[1280px] px-5 pb-24">
      <NavPill floating />

      <header className="rise-in mt-16 flex flex-col items-center gap-5 text-center">
        <h1 className="page-title">{project.name}</h1>
        <div className="flex flex-wrap items-center justify-center gap-2 text-[14px]" style={{ color: "var(--text-secondary)" }}>
          <span className="inline-flex items-center gap-2 font-semibold" style={{ color: "var(--text-primary)" }}>
            <CalendarDays width={15} height={15} aria-hidden="true" />
            {project.period}
          </span>
          <span className="meta-dot">•</span>
          {project.role}
          <span className="meta-dot">•</span>
          {project.readTime}
          <span className="meta-dot">•</span>
          {project.status}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {project.tags.map((tag) => (
            <span key={tag} className="chip">
              {tag}
            </span>
          ))}
        </div>
        {(project.liveUrl || project.githubUrl) && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            {project.liveUrl && (
              <a
                href={project.liveUrl}
                target="_blank"
                rel="noreferrer"
                className="about-outline-btn"
              >
                <span>Live site</span>
                <ArrowUpRight width={13} height={13} aria-hidden="true" />
              </a>
            )}
            {project.githubUrl && (
              <a
                href={project.githubUrl}
                target="_blank"
                rel="noreferrer"
                className="about-outline-btn"
              >
                <span>GitHub</span>
                <ArrowUpRight width={13} height={13} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
        <div className="mt-2 h-px w-full max-w-[720px]" style={{ background: "var(--surface-border-soft)" }} />
      </header>

      <div className="case-layout mx-auto mt-10">
        <div className="case-main min-w-0">
          {/* Screenshot preview or theme-aware hero diagram */}
          <div className="case-hero-shot bento-card">
            {hasHeroDiagram(project.slug) ? (
              <ProjectHeroDiagram slug={project.slug} />
            ) : (
              <ProjectMock
                slug={project.slug}
                image={project.image}
                alt={`${project.name} preview screenshot`}
                sizes="(max-width: 760px) 100vw, 760px"
                priority
              />
            )}
          </div>

          {/* Repos card (only shown when repository entries exist) */}
          {project.repos.length > 0 && (
            <details className="bento-card group mt-5" style={{ padding: 0 }}>
              <summary
                className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4"
                style={{ color: "var(--text-muted)" }}
              >
                <span className="section-label">
                  <FolderGit2 strokeWidth={2.2} aria-hidden="true" />
                  Repositories
                </span>
                <ChevronDown
                  width={16}
                  height={16}
                  aria-hidden="true"
                  className="transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="px-5 pb-4">
                {project.repos.map((repo) =>
                  repo.href ? (
                    <a
                      key={repo.name}
                      href={repo.href}
                      target="_blank"
                      rel="noreferrer"
                      className="repo-row repo-row-link"
                    >
                      <FolderGit2 aria-hidden="true" />
                      <span className="flex-1">{repo.name}</span>
                      <span className="repo-lang" style={{ background: repo.color }} aria-hidden="true" />
                      <span className="text-[12px]" style={{ color: "var(--text-faint)" }}>
                        {repo.lang}
                      </span>
                      <ArrowUpRight width={13} height={13} aria-hidden="true" />
                    </a>
                  ) : (
                    <div key={repo.name} className="repo-row">
                      <FolderGit2 aria-hidden="true" />
                      <span className="flex-1">{repo.name}</span>
                      <span className="repo-lang" style={{ background: repo.color }} aria-hidden="true" />
                      <span className="text-[12px]" style={{ color: "var(--text-faint)" }}>
                        {repo.lang}
                      </span>
                    </div>
                  )
                )}
              </div>
            </details>
          )}

          {/* Prose */}
          <div className="prose mt-8">
            {project.sections.map((section, i) => (
              <section key={section.id}>
                {section.level === 2 ? (
                  <h2 id={section.id}>{section.heading}</h2>
                ) : (
                  <h3 id={section.id}>{section.heading}</h3>
                )}

                {section.body?.map((paragraph, j) => (
                  <p key={j}>{renderInlineLinks(paragraph)}</p>
                ))}

                {section.table && (
                  <figure className="case-table-figure">
                    <div className="case-table-wrap">
                      <table className="case-table">
                        <thead>
                          <tr>
                            {section.table.columns.map((col) => (
                              <th
                                key={col.label}
                                scope="col"
                                className={col.align === "right" ? "is-right" : undefined}
                              >
                                {col.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {section.table.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => {
                                const align = section.table?.columns[cIdx]?.align;
                                const isObj = typeof cell === "object";
                                const text = isObj ? cell.value : cell;
                                const cls = [
                                  align === "right" ? "is-right" : "",
                                  isObj && cell.highlight ? "is-highlight" : "",
                                ]
                                  .filter(Boolean)
                                  .join(" ");
                                return (
                                  <td key={cIdx} className={cls || undefined}>
                                    {text}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {section.table.caption && <figcaption>{section.table.caption}</figcaption>}
                  </figure>
                )}

                {section.list && (
                  <ul>
                    {section.list.map((item, j) => (
                      <li key={j}>{renderInlineLinks(item)}</li>
                    ))}
                  </ul>
                )}

                {section.illustration && (
                  <figure className="case-illustration">
                    <IllustrationDiagram
                      name={section.illustration.diagram}
                      label={section.illustration.alt}
                    />
                    <figcaption>{section.illustration.caption}</figcaption>
                  </figure>
                )}

                {/* Optional architecture flow diagram after the decisions intro */}
                {showDiagram && section.id === "architecture-decisions" && (
                  <figure>
                    <ProjectDiagram slug={project.slug} />
                    <figcaption>How the pieces talk to each other.</figcaption>
                  </figure>
                )}

                {/* Status callout at the end of "What it is" */}
                {section.id === "what-it-is" && <div className="callout">{project.callout}</div>}

                {/* Next / back nav at the very end */}
                {i === project.sections.length - 1 && (
                  <div
                    className="mt-14 flex flex-wrap items-center justify-between gap-4 pt-6"
                    style={{ borderTop: "1px solid var(--surface-border-soft)" }}
                  >
                    <Link href="/projects" className="read-link" style={{ color: "var(--text-secondary)" }}>
                      All projects
                    </Link>
                    <NextProjectLink currentSlug={slug} />
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>

        {/* TOC on wide screens — kept in right rail so article stays centered */}
        <aside className="case-toc-rail hidden xl:block">
          <div className="sticky top-28">
            <CaseToc items={toc} />
          </div>
        </aside>
      </div>
    </main>
  );
}

function NextProjectLink({ currentSlug }: { currentSlug: string }) {
  const idx = projects.findIndex((p) => p.slug === currentSlug);
  const next = projects[(idx + 1) % projects.length];
  return (
    <Link href={`/projects/${next.slug}`} className="read-link">
      Next: {next.name}
    </Link>
  );
}
