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
    const timer = window.setTimeout(onRetry, intervalSec * 1000);
    return () => window.clearTimeout(timer);
  }, [active, onRetry, intervalSec]);
}
