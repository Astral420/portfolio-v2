"use client";

import { useState } from "react";
import { Bug, Plus, RotateCcw, Trash2, X } from "lucide-react";
import {
  makeCustomMusic,
  makeCustomProject,
  updateDevState,
  useDevState,
  writeDevState,
  type CustomMusicKind,
} from "@/lib/state/dev-store";
import { projects } from "@/lib/data/projects";

export function DevDebugTool() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"music" | "projects">("music");
  const [musicKind, setMusicKind] = useState<CustomMusicKind>("track");
  const [musicTitle, setMusicTitle] = useState("");
  const [musicArtist, setMusicArtist] = useState("");
  const [projectName, setProjectName] = useState("");
  const dev = useDevState();

  if (process.env.NODE_ENV === "production") return null;

  const addMusic = (kind: CustomMusicKind = musicKind, quick = false) => {
    const item = makeCustomMusic(
      kind,
      quick ? undefined : { title: musicTitle, artist: musicArtist }
    );
    updateDevState((prev) => ({
      ...prev,
      customMusic: [item, ...prev.customMusic],
    }));
    if (!quick) {
      setMusicTitle("");
      setMusicArtist("");
    }
  };

  const removeCustomMusic = (id: string) => {
    updateDevState((prev) => ({
      ...prev,
      customMusic: prev.customMusic.filter((m) => m.id !== id),
    }));
  };

  const togglePlaceholderMusic = () => {
    updateDevState((prev) => ({
      ...prev,
      hidePlaceholderMusic: !prev.hidePlaceholderMusic,
    }));
  };

  const addProject = (quick = false) => {
    const p = makeCustomProject(quick ? undefined : projectName);
    updateDevState((prev) => ({
      ...prev,
      customProjects: [...prev.customProjects, p],
    }));
    if (!quick) setProjectName("");
  };

  const toggleBuiltInProject = (slug: string) => {
    updateDevState((prev) => {
      const hidden = prev.hiddenProjectSlugs.includes(slug);
      return {
        ...prev,
        hiddenProjectSlugs: hidden
          ? prev.hiddenProjectSlugs.filter((s) => s !== slug)
          : [...prev.hiddenProjectSlugs, slug],
      };
    });
  };

  const removeCustomProject = (slug: string) => {
    updateDevState((prev) => ({
      ...prev,
      customProjects: prev.customProjects.filter((p) => p.slug !== slug),
    }));
  };

  const resetAll = () => {
    writeDevState({
      hidePlaceholderMusic: false,
      customMusic: [],
      hiddenProjectSlugs: [],
      customProjects: [],
    });
  };

  const customCounts = {
    artist: dev.customMusic.filter((m) => m.kind === "artist").length,
    track: dev.customMusic.filter((m) => m.kind === "track").length,
    album: dev.customMusic.filter((m) => m.kind === "album").length,
  };

  return (
    <div className="dev-tool-root" aria-live="polite">
      {!open ? (
        <button
          type="button"
          className="dev-tool-fab"
          onClick={() => setOpen(true)}
          aria-label="Open developer debug tool"
          title="Dev debug tool"
        >
          <Bug width={14} height={14} strokeWidth={2.2} aria-hidden="true" />
          <span>Dev</span>
        </button>
      ) : (
        <section className="dev-tool-panel bento-card" aria-label="Developer debug tool">
          <div className="dev-tool-head">
            <span className="section-label">
              <Bug width={13} height={13} aria-hidden="true" />
              Dev Tool
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="fm-icon-btn"
                onClick={resetAll}
                title="Reset all dev overrides"
                aria-label="Reset all dev overrides"
              >
                <RotateCcw width={13} height={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="fm-icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Close developer debug tool"
              >
                <X width={14} height={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="dev-tool-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "music"}
              data-active={tab === "music" ? "true" : undefined}
              onClick={() => setTab("music")}
            >
              Music
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "projects"}
              data-active={tab === "projects" ? "true" : undefined}
              onClick={() => setTab("projects")}
            >
              Projects
            </button>
          </div>

          {tab === "music" ? (
            <div className="dev-tool-body">
              <button
                type="button"
                className="dev-btn dev-btn-outline w-full justify-between"
                onClick={togglePlaceholderMusic}
              >
                <span>
                  {dev.hidePlaceholderMusic
                    ? "Restore placeholder music"
                    : "Remove placeholder music"}
                </span>
                <Trash2 width={12} height={12} aria-hidden="true" />
              </button>

              <div className="dev-tool-row">
                <select
                  className="dev-input"
                  value={musicKind}
                  onChange={(e) => setMusicKind(e.target.value as CustomMusicKind)}
                  aria-label="Music type"
                >
                  <option value="track">Track</option>
                  <option value="artist">Artist</option>
                  <option value="album">Album</option>
                </select>
                <input
                  className="dev-input"
                  placeholder="Name (optional)"
                  value={musicTitle}
                  onChange={(e) => setMusicTitle(e.target.value)}
                />
              </div>
              {musicKind !== "artist" && (
                <input
                  className="dev-input w-full"
                  placeholder="Artist (optional)"
                  value={musicArtist}
                  onChange={(e) => setMusicArtist(e.target.value)}
                />
              )}

              <div className="dev-tool-row">
                <button type="button" className="dev-btn flex-1" onClick={() => addMusic()}>
                  <Plus width={12} height={12} aria-hidden="true" />
                  Add {musicKind}
                </button>
                <button
                  type="button"
                  className="dev-btn dev-btn-outline"
                  onClick={() => {
                    addMusic("artist", true);
                    addMusic("track", true);
                    addMusic("album", true);
                  }}
                  title="Add one random artist, track, and album"
                >
                  +1 All
                </button>
              </div>

              <div className="dev-meta">
                Custom: {customCounts.artist} artists · {customCounts.track} tracks ·{" "}
                {customCounts.album} albums
              </div>

              {dev.customMusic.length > 0 && (
                <div className="dev-list">
                  {dev.customMusic.map((item) => (
                    <div className="dev-list-item" key={item.id}>
                      <div className="min-w-0 flex-1">
                        <div className="dev-list-title">{item.title}</div>
                        <div className="dev-list-sub">
                          {item.kind} · {item.artist}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="fm-icon-btn"
                        onClick={() => removeCustomMusic(item.id)}
                        aria-label={`Remove ${item.title}`}
                      >
                        <Trash2 width={12} height={12} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="dev-tool-body">
              <div className="dev-tool-row">
                <input
                  className="dev-input flex-1"
                  placeholder="Project name (optional)"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
                <button type="button" className="dev-btn" onClick={() => addProject()}>
                  <Plus width={12} height={12} aria-hidden="true" />
                  Add
                </button>
              </div>
              <p className="dev-meta">
                Auto-generates lorem ipsum copy. Home collage caps at top 4 projects.
              </p>

              <div className="dev-list">
                {projects.map((p) => {
                  const hidden = dev.hiddenProjectSlugs.includes(p.slug);
                  return (
                    <div className="dev-list-item" key={p.slug}>
                      <div className="min-w-0 flex-1">
                        <div
                          className="dev-list-title"
                          style={{ opacity: hidden ? 0.45 : 1 }}
                        >
                          {p.name}
                        </div>
                        <div className="dev-list-sub">
                          {hidden ? "hidden" : "built-in"}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="dev-btn dev-btn-outline"
                        onClick={() => toggleBuiltInProject(p.slug)}
                      >
                        {hidden ? "Restore" : "Remove"}
                      </button>
                    </div>
                  );
                })}
                {dev.customProjects.map((p) => (
                  <div className="dev-list-item" key={p.slug}>
                    <div className="min-w-0 flex-1">
                      <div className="dev-list-title">{p.name}</div>
                      <div className="dev-list-sub">custom · lorem ipsum</div>
                    </div>
                    <button
                      type="button"
                      className="fm-icon-btn"
                      onClick={() => removeCustomProject(p.slug)}
                      aria-label={`Remove ${p.name}`}
                    >
                      <Trash2 width={12} height={12} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
