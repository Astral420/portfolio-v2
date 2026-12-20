import { NavPill } from "@/components/nav-pill";
import { AboutCard } from "@/components/cards/about-card";
import { StuffCard } from "@/components/cards/stuff-card";
import { PhotoCard } from "@/components/cards/photo-card";
import { ProjectsCard } from "@/components/cards/projects-card";
import { NowPlayingCard } from "@/components/cards/now-playing-card";
import { MessageBoardCard } from "@/components/cards/message-board-card";
import { ChartCard } from "@/components/cards/chart-card";

export default function Home() {
  return (
    <main className="home-shell">
      {/* nav lives above the grid on small screens, spans full center column on desktop */}
      <div className="mb-2.5 flex lg:hidden">
        <NavPill wide />
      </div>

      <div className="home-grid">
        {/* left column */}
        <div className="home-col">
          <AboutCard />
          <StuffCard />
        </div>

        {/* center column */}
        <div className="home-col">
          <div className="hidden lg:flex w-full shrink-0">
            <NavPill wide />
          </div>
          <ProjectsCard photo={<PhotoCard />} nowPlaying={<NowPlayingCard />} />
        </div>

        {/* right column */}
        <div className="home-col">
          <MessageBoardCard />
          <ChartCard />
        </div>
      </div>
    </main>
  );
}
