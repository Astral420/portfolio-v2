"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Disc3, FolderOpen, Home, Moon, Sun, User } from "lucide-react";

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
    { href: "/music", label: "Music", icon: Disc3, exact: false },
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
      <nav className={navClass} aria-label="Main">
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
