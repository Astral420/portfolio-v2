import type { Metadata } from "next";
import { NavPill } from "@/components/layout/nav-pill";
import { TreemapWall } from "@/components/music/treemap-wall";

export const metadata: Metadata = {
  title: "Music - Roger Dy",
  description:
    "Live listening wall synced from Spotify - recently played tracks, artists, and albums with hover previews.",
};

export default function MusicPage() {
  return (
    <main className="fm-page">
      <NavPill floating />
      <TreemapWall />
    </main>
  );
}
