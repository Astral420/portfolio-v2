export type FormatRelativeTimeOptions = {
  nowMs?: number;
  justNowLabel?: string;
  useYesterday?: boolean;
  olderFormat?: "relative" | "shortDate";
};

export function formatRelativeTimeMs(
  timestampMs: number,
  options: FormatRelativeTimeOptions = {}
): string {
  const {
    nowMs = Date.now(),
    justNowLabel = "Just now",
    useYesterday = true,
    olderFormat = "relative",
  } = options;

  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));

  if (diffSec < 60) return justNowLabel;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (useYesterday && days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;

  if (olderFormat === "shortDate") {
    return new Date(timestampMs).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  }

  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export function formatRelativeTime(
  unixSeconds: number,
  nowMs = Date.now()
): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "";
  return formatRelativeTimeMs(unixSeconds * 1000, { nowMs });
}
