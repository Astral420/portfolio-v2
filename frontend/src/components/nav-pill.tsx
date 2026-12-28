"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { animate } from "framer-motion";
import { FolderOpen, Home, Moon, Sun, User } from "lucide-react";
import { siSpotify } from "simple-icons";
import { useNavigationMotion } from "@/components/motion-provider";
import { NAV_BOUNCE_SPRING, NAV_SETTLED_EVENT } from "@/lib/motion";

function SpotifyIcon({ className }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d={siSpotify.path} />
    </svg>
  );
}

const THEME_EVENT = "theme-change";

function subscribe(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
}

function getSnapshot(): "dark" | "light" {
  return document.documentElement.dataset.colorScheme === "light" ? "light" : "dark";
}

function getServerSnapshot(): "dark" | "light" {
  return "dark";
}

export function NavPill({
  floating = false,
  wide = false,
}: {
  floating?: boolean;
  wide?: boolean;
}) {
  const pathname = usePathname();
  const scheme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const navRef = useRef<HTMLElement | null>(null);
  const { animationsEnabled, transitionKind, transitionId, consumeOriginRect } =
    useNavigationMotion();

  useLayoutEffect(() => {
    const el = navRef.current;
    if (!el || !animationsEnabled || transitionKind === "none") return;

    const targetRect = el.getBoundingClientRect();
    // Skip hidden responsive duplicates (e.g., mobile NavPill on desktop)
    if (targetRect.width === 0 || targetRect.height === 0) return;

    const originRect = consumeOriginRect();
    const fallbackRatio = transitionKind === "sub-to-home" ? 0.78 : 1.24;
    const fromWidth = originRect
      ? originRect.width
      : Math.round(targetRect.width * fallbackRatio);
    const dx = originRect
      ? originRect.left +
      originRect.width / 2 -
      (targetRect.left + targetRect.width / 2)
      : 0;

    const controls = animate(
      el,
      {
        width: [fromWidth, targetRect.width],
        x: [dx, 0],
      },
      NAV_BOUNCE_SPRING
    );

    let cancelled = false;
    controls.finished.then(() => {
      if (cancelled) return;
      el.style.width = "";
      el.style.transform = "";
      window.dispatchEvent(new Event(NAV_SETTLED_EVENT));
    });

    return () => {
      cancelled = true;
      controls.stop();
      el.style.width = "";
      el.style.transform = "";
    };
  }, [animationsEnabled, transitionKind, transitionId, consumeOriginRect]);

  const toggle = () => {
    const next = scheme === "dark" ? "light" : "dark";
    document.documentElement.dataset.colorScheme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* private mode */
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  const items = [
    { href: "/", label: "Home", icon: Home, exact: true },
    { href: "/about", label: "About", icon: User, exact: false },
    { href: "/music", label: "Spotify", icon: SpotifyIcon, exact: false },
    { href: "/projects", label: "Projects", icon: FolderOpen, exact: false },
  ];

  const navClass = [
    "nav-pill",
    wide ? "nav-pill-wide" : "",
    floating ? "nav-pill-float-bar" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={floating ? "nav-float sticky top-0 z-50 flex justify-center pt-[var(--home-gap)] px-[var(--home-gap)]" : wide ? "w-full" : ""}>
      <nav ref={navRef} className={navClass} aria-label="Main">
        <div className="nav-items-group">
          {items.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link key={item.href} href={item.href} className="nav-item" data-active={active}>
                <item.icon strokeWidth={2.2} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
        <span className="nav-divider" aria-hidden="true" />
        <button
          type="button"
          className="icon-button nav-theme-btn"
          onClick={toggle}
          aria-label={`Switch to ${scheme === "dark" ? "light" : "dark"} mode`}
        >
          {scheme === "dark" ? <Moon strokeWidth={2.2} /> : <Sun strokeWidth={2.2} />}
        </button>
      </nav>
    </div>
  );
}
