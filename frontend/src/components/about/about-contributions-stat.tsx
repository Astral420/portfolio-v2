"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { fetchContributions } from "@/lib/api/github-api";

type AboutContributionsStatProps = {
  href: string;
  label: string;
  detail?: string;
  fallbackValue: string;
};

export function AboutContributionsStat({
  href,
  label,
  detail,
  fallbackValue,
}: AboutContributionsStatProps) {
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetchContributions(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setTotal(data.total);
        }
      })
      .catch(() => {
        // Keep fallback value silently if the backend is unavailable.
      });

    return () => {
      controller.abort();
    };
  }, []);

  const displayValue = total !== null ? total.toLocaleString() : fallbackValue;

  return (
    <Link href={href} className="about-stat-cell">
      <span className="about-stat-value">
        {displayValue}
        <ArrowUpRight strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="about-stat-label">
        {detail ?? label}
      </span>
    </Link>
  );
}
