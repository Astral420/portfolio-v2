"use client";

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Deterministic GitHub-style contribution chart, mirroring ruu.by's
 * activity heatmap. Values are hash-based so SSR and client render identically.
 * Uses a single delegated portal tooltip styled with ruu.by's elevated popup surface.
 */
function level(week: number, day: number): 0 | 1 | 2 | 3 {
  const h = (week * 7 + day) * 2654435761;
  const x = (h % 97) / 97;
  if (x < 0.42) return 0;
  if (x < 0.68) return 1;
  if (x < 0.88) return 2;
  return 3;
}

const WEEKS = 20;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

type CellData = {
  week: number;
  day: number;
  level: 0 | 1 | 2 | 3;
  count: number;
  dateLabel: string;
};

/* Anchor dates deterministically relative to a fixed snapshot date so SSR/client match. */
const ANCHOR_MS = Date.UTC(2026, 11, 19); // Dec 19, 2026

function buildCells(): CellData[] {
  const out: CellData[] = [];
  const totalDays = WEEKS * 7;
  for (let week = 0; week < WEEKS; week++) {
    for (let day = 0; day < 7; day++) {
      const lv = level(week, day);
      const count = lv === 0 ? 0 : lv * 3 + ((week + day) % 2);
      const offsetDays = totalDays - 1 - (week * 7 + day);
      const d = new Date(ANCHOR_MS - offsetDays * 86_400_000);
      const dateLabel = `${DAY_NAMES[d.getUTCDay()]}, ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
      out.push({ week, day, level: lv, count, dateLabel });
    }
  }
  return out;
}

const CELLS = buildCells();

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

export function ChartCard() {
  const [hovered, setHovered] = useState<ActiveTooltip | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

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

  return (
    <div className="bento-card rise-in flex flex-col gap-2 shrink-0" id="chart">
      <div className="flex items-center justify-between gap-2">
        <span className="section-label">
          <GithubMark />
          GitHub
        </span>
        <span className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
          1,247 contributions this year
        </span>
      </div>
      <div
        ref={gridRef}
        className="chart-grid"
        onPointerLeave={hideCell}
      >
        {CELLS.map((c) => {
          const summary =
            c.count === 0
              ? "No contributions"
              : `${c.count} ${c.count === 1 ? "contribution" : "contributions"}`;
          return (
            <div
              key={`${c.week}-${c.day}`}
              className="chart-cell"
              data-level={c.level}
              role="img"
              aria-label={`${summary} on ${c.dateLabel}`}
              onPointerEnter={(e) => showCell(e.currentTarget, c)}
            />
          );
        })}
      </div>

      {hovered &&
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
            <span className="chart-tooltip-date">{hovered.cell.dateLabel}</span>
          </div>,
          document.body
        )}
    </div>
  );
}
