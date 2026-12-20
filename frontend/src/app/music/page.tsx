import type { Metadata } from "next";
import { NavPill } from "@/components/nav-pill";
import { TreemapWall } from "@/components/music/treemap-wall";

export const metadata: Metadata = {
  title: "Music - Roger Dy",
  description:
    "Everything I've played - a cover-art collage that wraps around the nav, with recently played tracks, my playlists and recently played albums.",
};

export default function MusicPage() {
  return (
    <main className="fm-page">
      <NavPill floating />
      <TreemapWall />
    </main>
  );
}
