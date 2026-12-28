"use client";

import { useCallback, useEffect, useState } from "react";
import { isAbortError } from "@/lib/api/http";

export type PreviewStatus =
  | "idle"
  | "loading"
  | "playing"
  | "blocked"
  | "unavailable"
  | "error";

const TARGET_VOLUME = 0.35;
const FADE_IN_MS = 220;
const FADE_OUT_MS = 320;

// Shared singleton audio element so two previews never overlap across cards or pages.
let sharedAudio: HTMLAudioElement | null = null;
let sharedOwnerId = 0;
let sharedFadeRaf: number | null = null;
let sharedStopCallback: (() => void) | null = null;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function cancelFade() {
  if (sharedFadeRaf !== null) {
    cancelAnimationFrame(sharedFadeRaf);
    sharedFadeRaf = null;
  }
}

function getSharedAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "none";
    sharedAudio.volume = 0;
  }
  return sharedAudio;
}

function clearAudioHandlers(audio: HTMLAudioElement) {
  audio.ontimeupdate = null;
  audio.onended = null;
  audio.onerror = null;
  audio.onplaying = null;
}

function hardResetAudio(audio: HTMLAudioElement) {
  cancelFade();
  clearAudioHandlers(audio);
  audio.pause();
  audio.currentTime = 0;
  audio.volume = 0;
  audio.removeAttribute("src");
}

function fadeOutAndReset(audio: HTMLAudioElement, durationMs = FADE_OUT_MS) {
  cancelFade();
  clearAudioHandlers(audio);

  const startVolume = clampUnit(audio.volume);
  if (audio.paused || startVolume <= 0.004) {
    hardResetAudio(audio);
    return;
  }

  const start = performance.now();

  const step = (now: number) => {
    const t = clampUnit((now - start) / durationMs);
    // Smooth quadratic ease-out so the tail tapers naturally.
    const eased = 1 - Math.pow(1 - t, 2);
    audio.volume = clampUnit(startVolume * (1 - eased));

    if (t < 1 && !audio.paused) {
      sharedFadeRaf = requestAnimationFrame(step);
    } else {
      hardResetAudio(audio);
    }
  };

  sharedFadeRaf = requestAnimationFrame(step);
}

function stopSharedAudio(ownerId?: number, immediate = false) {
  if (ownerId !== undefined && sharedOwnerId !== ownerId) return;

  const cb = sharedStopCallback;
  sharedStopCallback = null;
  sharedOwnerId = 0;

  if (sharedAudio) {
    if (immediate) {
      hardResetAudio(sharedAudio);
    } else {
      fadeOutAndReset(sharedAudio);
    }
  }

  if (cb) {
    cb();
  }
}

function fadeIn(audio: HTMLAudioElement, target = TARGET_VOLUME) {
  cancelFade();
  const safeTarget = clampUnit(target);
  const start = performance.now();
  audio.volume = 0;

  const step = (now: number) => {
    const t = clampUnit((now - start) / FADE_IN_MS);
    audio.volume = clampUnit(safeTarget * t);
    if (t < 1 && !audio.paused) {
      sharedFadeRaf = requestAnimationFrame(step);
    } else {
      sharedFadeRaf = null;
    }
  };

  sharedFadeRaf = requestAnimationFrame(step);
}

let nextOwnerId = 1;

export function usePreviewAudio() {
  const [ownerId] = useState(() => nextOwnerId++);
  const [status, setStatus] = useState<PreviewStatus>("idle");
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  const stop = useCallback(
    (options?: { immediate?: boolean }) => {
      if (sharedOwnerId === ownerId) {
        sharedStopCallback = null;
        sharedOwnerId = 0;
        if (sharedAudio) {
          if (options?.immediate) {
            hardResetAudio(sharedAudio);
          } else {
            fadeOutAndReset(sharedAudio);
          }
        }
      }
      setStatus("idle");
      setPlayingUrl(null);
      setProgress(0);
    },
    [ownerId]
  );

  const play = useCallback(
    async (url: string): Promise<boolean> => {
      // Cancel any previous owner cleanly before switching tracks.
      if (sharedOwnerId !== 0 && sharedOwnerId !== ownerId) {
        stopSharedAudio(undefined, true);
      }

      const audio = getSharedAudio();
      sharedOwnerId = ownerId;
      sharedStopCallback = () => {
        setStatus("idle");
        setPlayingUrl(null);
        setProgress(0);
      };

      cancelFade();
      clearAudioHandlers(audio);
      audio.pause();
      audio.src = url;
      audio.currentTime = 0;
      audio.volume = 0;

      setStatus("loading");
      setPlayingUrl(url);
      setProgress(0);

      audio.onplaying = () => {
        if (sharedOwnerId !== ownerId) return;
        setStatus("playing");
        fadeIn(audio);
      };

      audio.ontimeupdate = () => {
        if (sharedOwnerId !== ownerId) return;
        if (audio.duration > 0 && Number.isFinite(audio.duration)) {
          setProgress(clampUnit(audio.currentTime / audio.duration));
        }
      };

      audio.onended = () => {
        if (sharedOwnerId !== ownerId) return;
        setProgress(1);
        setStatus("idle");
        setPlayingUrl(null);
        sharedStopCallback = null;
        sharedOwnerId = 0;
      };

      audio.onerror = () => {
        if (sharedOwnerId !== ownerId) return;
        setStatus("error");
        setPlayingUrl(null);
        setProgress(0);
      };

      try {
        await audio.play();
        return true;
      } catch (err) {
        if (sharedOwnerId !== ownerId) return false;
        if (isAbortError(err)) {
          return false;
        }
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          setStatus("blocked");
          return false;
        }
        setStatus("error");
        return false;
      }
    },
    [ownerId]
  );

  useEffect(() => {
    return () => {
      stopSharedAudio(ownerId, false);
    };
  }, [ownerId]);

  return {
    status,
    setStatus,
    playingUrl,
    progress,
    play,
    stop,
    isPlaying: status === "playing",
  };
}
