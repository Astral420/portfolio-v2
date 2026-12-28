"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { ArrowUpRight } from "lucide-react";

type AboutHashStatProps = {
  href: string;
  value: string;
  label: string;
  detail?: string;
  live?: boolean;
};

export function AboutHashStat({
  href,
  value,
  label,
  detail,
  live,
}: AboutHashStatProps) {
  const targetId = href.startsWith("#") ? href.slice(1) : "";
  const lastScrollYRef = useRef(0);
  const ignoreResetUntilRef = useRef(0);

  useEffect(() => {
    if (!targetId) return;
    lastScrollYRef.current = window.scrollY;

    const clearHash = () => {
      if (window.location.hash !== href) return;
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    };

    const onScroll = () => {
      const y = window.scrollY;
      const scrollingUp = y < lastScrollYRef.current;
      lastScrollYRef.current = y;

      if (window.location.hash !== href) return;
      if (Date.now() < ignoreResetUntilRef.current) return;

      if (y <= 16) {
        clearHash();
        return;
      }

      if (!scrollingUp) return;

      const target = document.getElementById(targetId);
      if (target && target.getBoundingClientRect().top > window.innerHeight * 0.35) {
        clearHash();
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [href, targetId]);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!targetId) return;
    const target = document.getElementById(targetId);
    if (!target) return;

    e.preventDefault();
    ignoreResetUntilRef.current = Date.now() + 900;
    lastScrollYRef.current = window.scrollY;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    if (window.location.hash !== href) {
      window.history.replaceState(null, "", href);
    }
  };

  return (
    <a href={href} onClick={handleClick} className="about-stat-cell">
      <span className="about-stat-value">
        {value}
        <ArrowUpRight strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="about-stat-label">
        {live && <span className="about-live-dot" aria-hidden="true" />}
        {detail ?? label}
      </span>
    </a>
  );
}
