"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { animate } from "framer-motion";
import { DizzyFaceIcon } from "@/components/dizzy-icon";
import { useNavigationMotion } from "@/components/motion-provider";
import {
  CHART_SHIVER_DELAY,
  CHART_SHIVER_DURATION,
  CHART_SHIVER_KEYFRAMES,
} from "@/lib/motion";
import {
  fetchContributions,
  GitHubApiError,
  type ContributionCell,
  type ContributionLevel,
} from "@/lib/github-api";
import { httpStatusLabel } from "@/lib/music-api";

/**
 * GitHub-style contribution chart wired to the backend proxy endpoint
 * (/api/github/contributions).
 *
 * Loading & error behavior:
 *   - While fetching, desktop (reduced motion off) runs a randomized scatter
 *     animation across the active 20x7 grid cells (zero diagonal stripes).
 *   - Mobile and reduced-motion users see a clean static grid while loading.
 *   - If the endpoint cannot be reached or returns an error, displays the
 *     shared DizzyFaceIcon + highlighted HTTP status and auto-retries every 30s.
 *   - When data resolves, the active cells settle smoothly into their values.
 */

const WEEKS = 20;
const DAYS = 7;
const TOTAL_CELLS = WEEKS * DAYS;
const MS_PER_DAY = 86_400_000;
const SCATTER_TICK_MS = 240;
const MIN_LOADING_DISPLAY_MS = 2600;
const RETRY_INTERVAL_SEC = 30;

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

type Level = ContributionLevel;

type CellData = {
  week: number;
  day: number;
  level: Level;
  count: number;
  dateLabel: string;
};

type ChartErrorState = {
  status: number | null;
  label: string;
  message: string;
};

function buildEmptyGrid(): CellData[] {
  const out: CellData[] = [];
  for (let week = 0; week < WEEKS; week++) {
    for (let day = 0; day < DAYS; day++) {
      out.push({ week, day, level: 0, count: 0, dateLabel: "" });
    }
  }
  return out;
}

const EMPTY_CELLS = buildEmptyGrid();

function formatDateLabel(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return `${DAY_NAMES[parsed.getUTCDay()]}, ${MONTH_NAMES[parsed.getUTCMonth()]} ${parsed.getUTCDate()}, ${parsed.getUTCFullYear()}`;
}

function parseUtcDate(isoDate: string): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

function normalizeCells(rawCells: ContributionCell[]): CellData[] {
  if (rawCells.length === 0) return EMPTY_CELLS;

  const byDate = new Map<string, ContributionCell>();
  let latestMs: number | null = null;

  for (const item of rawCells) {
    const key = item.date.slice(0, 10);
    const ms = parseUtcDate(key);
    if (ms === null) continue;
    byDate.set(key, item);
    if (latestMs === null || ms > latestMs) latestMs = ms;
  }

  // Fallback to positional alignment if dates are missing or invalid.
  if (latestMs === null) {
    const trimmed = rawCells.slice(-TOTAL_CELLS);
    const pad = Math.max(0, TOTAL_CELLS - trimmed.length);
    const out: CellData[] = [];

    for (let i = 0; i < TOTAL_CELLS; i++) {
      const week = Math.floor(i / DAYS);
      const day = i % DAYS;
      const item = i >= pad ? trimmed[i - pad] : undefined;
      out.push({
        week,
        day,
        level: item ? item.level : 0,
        count: item ? item.count : 0,
        dateLabel: item?.date ? formatDateLabel(item.date) : "",
      });
    }
    return out;
  }

  // Align columns to Sun..Sat weeks ending with the week of the latest date.
  const latestDate = new Date(latestMs);
  const startOfLatestWeekMs = latestMs - latestDate.getUTCDay() * MS_PER_DAY;
  const gridStartMs = startOfLatestWeekMs - (WEEKS - 1) * DAYS * MS_PER_DAY;

  const out: CellData[] = [];
  for (let i = 0; i < TOTAL_CELLS; i++) {
    const week = Math.floor(i / DAYS);
    const day = i % DAYS;
    const cellDate = new Date(gridStartMs + i * MS_PER_DAY);
    const iso = cellDate.toISOString().slice(0, 10);
    const item = byDate.get(iso);
    out.push({
      week,
      day,
      level: item ? item.level : 0,
      count: item ? item.count : 0,
      dateLabel: item ? formatDateLabel(iso) : "",
    });
  }
  return out;
}

function makeInitialScatter(): Level[] {
  const levels: Level[] = new Array(TOTAL_CELLS).fill(0);
  // Seed an even, organic scatter across the grid on first frame.
  for (let i = 0; i < TOTAL_CELLS; i++) {
    const r = Math.random();
    if (r > 0.88) levels[i] = 3;
    else if (r > 0.72) levels[i] = 2;
    else if (r > 0.56) levels[i] = 1;
  }
  return levels;
}

function stepScatter(prev: Level[]): Level[] {
  const next = prev.slice();
  // Gently decay a subset of currently lit cells.
  for (let i = 0; i < TOTAL_CELLS; i++) {
    if (next[i] > 0 && Math.random() < 0.34) {
      next[i] = (next[i] - 1) as Level;
    }
  }
  // Light up a fresh random handful across the active grid.
  const bursts = 16 + Math.floor(Math.random() * 12);
  for (let b = 0; b < bursts; b++) {
    const idx = Math.floor(Math.random() * TOTAL_CELLS);
    const r = Math.random();
    next[idx] = r > 0.7 ? 3 : r > 0.35 ? 2 : 1;
  }
  return next;
}

function GithubMark() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.69 1.25 3.34.95.1-.74.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.04 11.04 0 0 1 2.89-.39c.98 0 1.97.13 2.89.39 2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.24 2.76.12 3.05.74.8 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.02 2.79-.02 3.17 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
    </svg>
  );
}

type ActiveTooltip = {
  cell: CellData;
  x: number;
  y: number;
  side: "top" | "bottom";
};

export type ChartCardProps = {
  /** Optional explicit override; omit to fetch from /api/github/contributions. */
  status?: "loading" | "ready" | "error";
  errorCode?: number | null;
  errorMessage?: string;
  totalLabel?: string;
};

export function ChartCard({
  status: forcedStatus,
  errorCode = null,
  errorMessage,
  totalLabel: forcedTotalLabel,
}: ChartCardProps = {}) {
  const { animationsEnabled, chartHighlightPending, clearChartHighlight } =
    useNavigationMotion();
  const [hovered, setHovered] = useState<ActiveTooltip | null>(null);
  const [fetchStatus, setFetchStatus] = useState<"loading" | "ready" | "error">("loading");
  const [cells, setCells] = useState<CellData[]>(EMPTY_CELLS);
  const [totalLabel, setTotalLabel] = useState<string>("");
  const [loadError, setLoadError] = useState<ChartErrorState | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [scatterLevels, setScatterLevels] = useState<Level[]>(() =>
    new Array(TOTAL_CELLS).fill(0)
  );
  const cardRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const status = forcedStatus ?? fetchStatus;
  const isLoading = status === "loading";
  const isError = status === "error";

  // Load contribution data from the backend proxy endpoint (/api/github/contributions).
  useEffect(() => {
    if (forcedStatus !== undefined) return;

    const controller = new AbortController();
    const startedAt = Date.now();
    let settleTimer: number | null = null;

    const finishAfterDwell = (apply: () => void) => {
      const elapsed = Date.now() - startedAt;
      const wait = Math.max(0, MIN_LOADING_DISPLAY_MS - elapsed);
      if (wait === 0) {
        if (!controller.signal.aborted) apply();
        return;
      }
      settleTimer = window.setTimeout(() => {
        if (!controller.signal.aborted) apply();
      }, wait);
    };

    fetchContributions(controller.signal)
      .then((data) => {
        finishAfterDwell(() => {
          setCells(normalizeCells(data.cells));
          const noun = data.total === 1 ? "contribution" : "contributions";
          setTotalLabel(`${data.total.toLocaleString()} ${noun} this year`);
          setLoadError(null);
          setFetchStatus("ready");
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        finishAfterDwell(() => {
          if (err instanceof GitHubApiError) {
            setLoadError({
              status: err.status,
              label: err.statusLabel,
              message: err.message,
            });
          } else {
            setLoadError({
              status: null,
              label: "Connection Lost",
              message: "Could not retrieve GitHub contributions.",
            });
          }
          setFetchStatus("error");
        });
      });

    return () => {
      controller.abort();
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [forcedStatus, retryAttempt]);

  // Auto-retry silently every 30 seconds after a failed fetch.
  useEffect(() => {
    if (forcedStatus !== undefined || fetchStatus !== "error") return;
    const retry = window.setTimeout(() => {
      setFetchStatus("loading");
      setRetryAttempt((n) => n + 1);
    }, RETRY_INTERVAL_SEC * 1000);
    return () => window.clearTimeout(retry);
  }, [forcedStatus, fetchStatus]);

  // Randomized scatter across the active grid while loading (desktop, motion allowed).
  useEffect(() => {
    if (!isLoading || !animationsEnabled) return;

    const first = window.setTimeout(() => {
      setScatterLevels(makeInitialScatter());
    }, 0);
    const timer = window.setInterval(() => {
      setScatterLevels((prev) => stepScatter(prev));
    }, SCATTER_TICK_MS);

    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [isLoading, animationsEnabled]);

  // Play a brief freezing-shiver animation when arriving from /about -> /#chart.
  useEffect(() => {
    if (!chartHighlightPending) return;
    if (!animationsEnabled) {
      clearChartHighlight();
      return;
    }

    const el = cardRef.current;
    if (!el) return;

    const controls = animate(el, CHART_SHIVER_KEYFRAMES, {
      duration: CHART_SHIVER_DURATION,
      delay: CHART_SHIVER_DELAY,
      ease: "linear",
    });

    let cancelled = false;
    controls.finished.then(() => {
      if (cancelled) return;
      el.style.transform = "";
      clearChartHighlight();
    });

    return () => {
      cancelled = true;
      controls.stop();
      el.style.transform = "";
    };
  }, [chartHighlightPending, animationsEnabled, clearChartHighlight]);

  const showCell = useCallback((el: HTMLElement, cell: CellData) => {
    const rect = el.getBoundingClientRect();
    const estWidth = 172;
    const estHeight = 46;
    const half = estWidth / 2;
    const x = Math.max(8 + half, Math.min(window.innerWidth - 8 - half, rect.left + rect.width / 2));
    const side = rect.top < estHeight + 16 ? "bottom" : "top";
    const y = side === "top" ? rect.top - 8 : rect.bottom + 8;
    setHovered({ cell, x, y, side });
  }, []);

  const hideCell = useCallback(() => setHovered(null), []);

  const effectiveErrorCode = errorCode !== null ? errorCode : loadError?.status ?? null;
  const effectiveErrorLabel = httpStatusLabel(effectiveErrorCode, loadError?.label);
  const metaLabel = isLoading
    ? "Fetching..."
    : isError
      ? ""
      : forcedTotalLabel ?? totalLabel;

  return (
    <div
      ref={cardRef}
      className="bento-card rise-in flex flex-col gap-2 shrink-0"
      id="chart"
      data-chart-status={status}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="section-label">
          <GithubMark />
          GitHub
        </span>
        {metaLabel && (
          <span
            className="text-[11px] truncate tabular-nums"
            style={{ color: "var(--text-muted)" }}
          >
            {metaLabel}
          </span>
        )}
      </div>

      {isError ? (
        <div
          className="chart-error-state"
          role="status"
          aria-live="polite"
          aria-label={
            errorMessage ||
            `${effectiveErrorCode ?? "Offline"} ${effectiveErrorLabel}`
          }
        >
          <div className="http-status-emoji http-status-emoji-compact" aria-hidden="true">
            <DizzyFaceIcon width={44} height={44} strokeWidth={1.6} />
          </div>
          <div className="http-status-stack">
            <span className="http-status-code http-status-code-compact">
              {effectiveErrorCode !== null ? effectiveErrorCode : "OFFLINE"}
            </span>
            <span className="http-status-meta">{effectiveErrorLabel}</span>
          </div>
        </div>
      ) : (
        <div
          ref={gridRef}
          className="chart-grid"
          data-loading={isLoading ? "true" : undefined}
          onPointerLeave={isLoading ? undefined : hideCell}
        >
          {cells.map((c, idx) => {
            const activeLevel = isLoading
              ? animationsEnabled
                ? scatterLevels[idx] ?? 0
                : 0
              : c.level;
            const summary =
              c.count === 0
                ? "No contributions"
                : `${c.count} ${c.count === 1 ? "contribution" : "contributions"}`;

            return (
              <div
                key={`${c.week}-${c.day}`}
                className="chart-cell"
                data-level={activeLevel}
                role="img"
                aria-label={
                  isLoading
                    ? "Loading contribution data"
                    : c.dateLabel
                      ? `${summary} on ${c.dateLabel}`
                      : summary
                }
                onPointerEnter={
                  isLoading || !c.dateLabel
                    ? undefined
                    : (e) => showCell(e.currentTarget, c)
                }
              />
            );
          })}
        </div>
      )}

      {!isError &&
        !isLoading &&
        hovered &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            className="hover-card-popup chart-tooltip"
            data-side={hovered.side}
            data-ready="true"
            style={{
              left: `${hovered.x}px`,
              top: `${hovered.y}px`,
            }}
          >
            <span className="chart-tooltip-count">
              {hovered.cell.count === 0
                ? "No contributions"
                : `${hovered.cell.count} ${hovered.cell.count === 1 ? "contribution" : "contributions"}`}
            </span>
            {hovered.cell.dateLabel && (
              <span className="chart-tooltip-date">{hovered.cell.dateLabel}</span>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
