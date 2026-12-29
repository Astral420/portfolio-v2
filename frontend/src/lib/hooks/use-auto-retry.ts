"use client";

import { useEffect } from "react";

export const RETRY_INTERVAL_SEC = 30;

export function useAutoRetry(
  active: boolean,
  onRetry: () => void,
  intervalSec = RETRY_INTERVAL_SEC
): void {
  useEffect(() => {
    if (!active) return;

    let timer: number | null = null;

    const clear = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = () => {
      clear();
      if (document.hidden || !navigator.onLine) return;
      timer = window.setTimeout(onRetry, intervalSec * 1000);
    };

    const onVisibilityOrOnline = () => {
      if (document.hidden || !navigator.onLine) {
        clear();
      } else {
        schedule();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibilityOrOnline);
    window.addEventListener("online", onVisibilityOrOnline);
    window.addEventListener("offline", onVisibilityOrOnline);
    return () => {
      clear();
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onVisibilityOrOnline);
      window.removeEventListener("offline", onVisibilityOrOnline);
    };
  }, [active, onRetry, intervalSec]);
}
