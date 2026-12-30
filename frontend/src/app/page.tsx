import { NavPill } from "@/components/layout/nav-pill";
import { HomeCollageItem, HomeShell } from "@/components/layout/home-collage-item";
import { AboutCard } from "@/components/cards/about-card";
import { StuffCard } from "@/components/cards/stuff-card";
import { PhotoCard } from "@/components/cards/photo-card";
import { ProjectsCard } from "@/components/cards/projects-card";
import { NowPlayingCard } from "@/components/cards/now-playing-card";
import { MessageBoardCard } from "@/components/cards/message-board-card";
import { ChartCard } from "@/components/cards/chart-card";
import { MAX_FEATURED_PROJECTS, getFeaturedProjects } from "@/lib/data/projects";

export default function Home() {
  const featuredProjects = getFeaturedProjects().map((p) => ({
    slug: p.slug,
    href: `/projects/${p.slug}`,
    name: p.name,
    tagline: p.tagline,
    status: p.status,
    mockSlug: p.slug,
  }));

  return (
    <HomeShell>
      {/* nav lives above the grid on small screens, spans full center column on desktop */}
      <div className="mb-2.5 flex lg:hidden">
        <NavPill wide />
      </div>

      <div className="home-grid">
        {/* left column */}
        <div className="home-col">
          <HomeCollageItem order={0} className="flex flex-1 min-h-0 flex-col">
            <AboutCard />
          </HomeCollageItem>
          <HomeCollageItem order={4} className="shrink-0">
            <StuffCard />
          </HomeCollageItem>
        </div>

        {/* center column */}
        <div className="home-col">
          <div className="hidden lg:flex w-full shrink-0">
            <NavPill wide />
          </div>
          <ProjectsCard
            featuredProjects={featuredProjects}
            maxFeatured={MAX_FEATURED_PROJECTS}
            photo={<PhotoCard />}
            nowPlaying={<NowPlayingCard />}
          />
        </div>

        {/* right column */}
        <div className="home-col">
          <HomeCollageItem order={1} className="flex flex-1 min-h-0 flex-col">
            <MessageBoardCard />
          </HomeCollageItem>
          <HomeCollageItem order={5} className="shrink-0">
            <ChartCard />
          </HomeCollageItem>
        </div>
      </div>
    </HomeShell>
  );
}
