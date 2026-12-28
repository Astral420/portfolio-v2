/**
 * Typed client for the portfolio GitHub Contributions API
 * (docs/github-api.md & docs/openapi.yaml).
 * All browser requests go through the same-origin Next.js proxy route at
 * /api/github/contributions.
 */

import { ApiError, fetchJson } from "@/lib/api/http";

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

export class GitHubApiError extends ApiError {
  constructor(status: number | null, statusText?: string, message?: string) {
    super(status, statusText, message, "GitHubApiError");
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
  const raw = await fetchJson<unknown>(GITHUB_CONTRIBUTIONS_ENDPOINT, {
    signal,
    makeError: (status, statusText) =>
      new GitHubApiError(
        status,
        status === null ? "Connection Lost" : statusText,
        "Could not retrieve GitHub contributions."
      ),
  });
  return normalizePayload(raw);
}
