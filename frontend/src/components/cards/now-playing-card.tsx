"use client";

import { Disc3, Music } from "lucide-react";
import Link from "next/link";
import { SectionLabel } from "@/components/section-label";
import { CoverArt } from "@/components/music/covers";
import {
  albumById,
  albumTracklist,
  artistById,
  playsFor,
  recentAlbums,
  recentScrobbles,
  type Album,
} from "@/lib/music";
import { useDevState } from "@/lib/dev-store";

const defaultCurrent = recentScrobbles[0];
const defaultCurrentAlbum = defaultCurrent ? albumById(defaultCurrent.albumId) : undefined;

const fanAlbums: Album[] = recentAlbums
  .filter((r) => r.albumId !== defaultCurrent?.albumId)
  .slice(0, 4)
  .map(({ albumId }) => albumById(albumId))
  .filter((a): a is Album => Boolean(a));

function trackPlays(albumId: string, track: string): number {
  const row = albumTracklist(albumId).find((t) => t.title === track);
  return row?.plays ?? 1;
}

const fanRecency = new Map(
  recentScrobbles.map((s) => [s.albumId, `${s.track} - ${trackPlays(s.albumId, s.track)} plays`])
);

/**
 * Compact square "Now playing" card matching ruu.by's Last.fm home tile.
 * Respects dev debug overrides so clearing placeholder music reflects live.
 */
export function NowPlayingCard() {
  const dev = useDevState();
  const customLatest = dev.customMusic.find((m) => m.kind === "track") ?? dev.customMusic[0];

  const showPlaceholder = !dev.hidePlaceholderMusic && defaultCurrent && defaultCurrentAlbum;
  const activeAlbum: Album | undefined = customLatest
    ? {
      id: customLatest.id,
      title: customLatest.album,
      artist: customLatest.artist,
      artistId: customLatest.id,
      year: customLatest.year,
      base: customLatest.plays,
      kind: customLatest.artKind,
      palette: customLatest.palette,
      tracks: [customLatest.title],
    }
    : showPlaceholder
      ? defaultCurrentAlbum
      : undefined;

  if (!activeAlbum) {
    return (
      <Link
        href="/music"
        className="bento-card np-card np-card-square rise-in"
        id="now-playing"
        aria-label="No music playing yet. Open the music library."
      >
        <SectionLabel icon={Music}>Now playing</SectionLabel>
        <div className="np-empty-state">
          <Disc3 width={28} height={28} strokeWidth={1.6} aria-hidden="true" />
          <p>Waiting for music</p>
        </div>
      </Link>
    );
  }

  const title = customLatest ? customLatest.title : defaultCurrent.track;
  const artistName = customLatest ? customLatest.artist : defaultCurrent.artist;
  const plays = customLatest
    ? customLatest.plays
    : trackPlays(activeAlbum.id, defaultCurrent.track);
  const artist = !customLatest ? artistById(activeAlbum.artistId) : undefined;
  const artistTotal = customLatest
    ? customLatest.plays
    : artist
      ? playsFor(artist.base, artist.id)
      : 0;
  const visibleFans = dev.hidePlaceholderMusic ? [] : fanAlbums;
  const recentNames = visibleFans.map((a) => a.title).join(", ");

  return (
    <Link
      href="/music"
      className="bento-card np-card np-card-square rise-in"
      id="now-playing"
      aria-label={`Now playing: ${title} by ${artistName}. ${recentNames ? `Recently played: ${recentNames}. ` : ""
        }Open the music library.`}
    >
      <SectionLabel icon={Music}>Listening To</SectionLabel>

      <div className="np-blur" aria-hidden="true">
        <div className="np-blur-art">
          <CoverArt album={activeAlbum} />
        </div>
      </div>

      <div className="np-body">
        <div className="np-stage">
          {visibleFans.map((album, i) => (
            <div
              className="np-fan"
              data-corner={["bl", "br", "tl", "tr"][i] ?? "bl"}
              key={album.id}
              title={`${album.title} - ${album.artist}`}
            >
              <div className="np-fan-art">
                <CoverArt album={album} />
              </div>
              {fanRecency.get(album.id) && (
                <span className="sr-only">{fanRecency.get(album.id)}</span>
              )}
            </div>
          ))}
          <div className="np-face">
            <CoverArt album={activeAlbum} />
          </div>
        </div>

        <div className="np-info">
          <p className="np-track">
            {title} <span className="np-count">- {plays}</span>
          </p>
          <p className="np-artist">
            {artistName} <span className="np-count">- {artistTotal}</span>
          </p>
        </div>
      </div>
    </Link>
  );
}
