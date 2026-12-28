/**
 * Typed client for the portfolio GitHub Contributions API
 * (docs/github-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy route at
 * /api/github/contributions.
 */

import { httpStatusLabel } from "@/lib/music-api";

export const GITHUB_CONTRIBUTIONS_ENDPOINT = "/api/github/contributions";

export type ContributionLevel = 0 | 1 | 2 | 3;

export type ContributionCell = {
  date: string;
  count: number;
  level: ContributionLevel;
};

export type ContributionsPayload = {
  total: number;
  cells: ContributionCell[];
};

export class GitHubApiError extends Error {
  readonly status: number | null;
  readonly statusLabel: string;

  constructor(status: number | null, statusText?: string, message?: string) {
    const label = httpStatusLabel(status, statusText);
    super(message || (status ? `HTTP ${status} ${label}` : label));
    this.name = "GitHubApiError";
    this.status = status;
    this.statusLabel = label;
  }
}

function clampContributionLevel(raw: unknown): ContributionLevel {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  if (raw >= 3) return 3;
  if (raw === 2) return 2;
  if (raw === 1) return 1;
  return 0;
}

function normalizePayload(raw: unknown): ContributionsPayload {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const total =
    typeof data.total === "number" && Number.isFinite(data.total)
      ? Math.max(0, Math.round(data.total))
      : 0;

  const rawCells = Array.isArray(data.cells) ? data.cells : [];
  const cells: ContributionCell[] = [];

  for (const item of rawCells) {
    if (!item || typeof item !== "object") continue;
    const cell = item as Record<string, unknown>;
    const date = typeof cell.date === "string" ? cell.date : "";
    const count =
      typeof cell.count === "number" && Number.isFinite(cell.count)
        ? Math.max(0, Math.round(cell.count))
        : 0;
    const level =
      typeof cell.level === "number"
        ? clampContributionLevel(cell.level)
        : count === 0
          ? 0
          : count < 3
            ? 1
            : count < 7
              ? 2
              : 3;
    cells.push({ date, count, level });
  }

  return { total, cells };
}

export async function fetchContributions(
  signal?: AbortSignal
): Promise<ContributionsPayload> {
  let res: Response;
  try {
    res = await fetch(GITHUB_CONTRIBUTIONS_ENDPOINT, { signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    throw new GitHubApiError(
      null,
      "Connection Lost",
      "Could not retrieve GitHub contributions."
    );
  }

  if (!res.ok) {
    throw new GitHubApiError(
      res.status,
      res.statusText,
      "Could not retrieve GitHub contributions."
    );
  }

  const raw = (await res.json()) as unknown;
  return normalizePayload(raw);
}
