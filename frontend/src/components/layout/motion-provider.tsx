"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { MotionConfig, useReducedMotion } from "framer-motion";
import {
  DESKTOP_MEDIA_QUERY,
  MOTION_ENABLED,
  getNavTransitionKind,
  type NavTransitionKind,
} from "@/lib/utils/motion";

export type NavRectSnapshot = {
  width: number;
  height: number;
  left: number;
  top: number;
};

type NavigationMotionContextValue = {
  /** Whether Framer Motion transitions are active (desktop, reduced-motion off, global toggle on). */
  animationsEnabled: boolean;
  /** True only when on desktop and motion is allowed. */
  isDesktop: boolean;
  /** Whether the user prefers reduced motion. */
  prefersReducedMotion: boolean;
  /** Route transition kind derived from the previous pathname -> current pathname. */
  transitionKind: NavTransitionKind;
  /** Unique monotonically increasing counter per route navigation to re-trigger animations cleanly. */
  transitionId: number;
  /** Rect of the visible .nav-pill captured immediately before the last navigation. */
  consumeOriginRect: () => NavRectSnapshot | null;
  /** True when the user clicked a `/#chart` link (e.g. from About) to highlight the chart. */
  chartHighlightPending: boolean;
  /** Clears the pending chart highlight after the shiver completes or is skipped. */
  clearChartHighlight: () => void;
};

const NavigationMotionContext = createContext<NavigationMotionContextValue>({
  animationsEnabled: false,
  isDesktop: false,
  prefersReducedMotion: false,
  transitionKind: "none",
  transitionId: 0,
  consumeOriginRect: () => null,
  chartHighlightPending: false,
  clearChartHighlight: () => {},
});

function subscribeDesktop(callback: () => void) {
  const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getDesktopSnapshot(): boolean {
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getDesktopServerSnapshot(): boolean {
  return false;
}

function captureVisibleNavRect(): NavRectSnapshot | null {
  const pills = document.querySelectorAll<HTMLElement>(".nav-pill");
  for (const el of pills) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return {
        width: r.width,
        height: r.height,
        left: r.left,
        top: r.top,
      };
    }
  }
  return null;
}

export function MotionProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    getDesktopSnapshot,
    getDesktopServerSnapshot
  );

  const animationsEnabled = MOTION_ENABLED && isDesktop && !prefersReducedMotion;

  const originRectRef = useRef<NavRectSnapshot | null>(null);
  const [chartHighlightPending, setChartHighlightPending] = useState(false);
  const [navState, setNavState] = useState<{
    current: string;
    previous: string | null;
    kind: NavTransitionKind;
    id: number;
  }>({ current: pathname, previous: null, kind: "none", id: 0 });

  // Derive transition kind synchronously during render so newly mounted
  // pages (NavPill & Home collage) see it on their very first frame.
  if (navState.current !== pathname) {
    setNavState({
      current: pathname,
      previous: navState.current,
      kind: getNavTransitionKind(navState.current, pathname),
      id: navState.id + 1,
    });
    if (pathname !== "/" && chartHighlightPending) {
      setChartHighlightPending(false);
    }
  }

  // Capture the visible nav pill rect whenever the user clicks any internal link
  // (works from the nav bar, photo card, project tiles, and now playing card).
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/")) return;

      const rect = captureVisibleNavRect();
      if (rect) {
        originRectRef.current = rect;
      }

      if (href === "/#chart") {
        setChartHighlightPending(true);
      } else {
        setChartHighlightPending(false);
      }
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  const consumeOriginRect = useCallback(() => {
    const rect = originRectRef.current;
    originRectRef.current = null;
    return rect;
  }, []);

  const clearChartHighlight = useCallback(() => {
    setChartHighlightPending(false);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <NavigationMotionContext.Provider
        value={{
          animationsEnabled,
          isDesktop,
          prefersReducedMotion,
          transitionKind: navState.kind,
          transitionId: navState.id,
          consumeOriginRect,
          chartHighlightPending,
          clearChartHighlight,
        }}
      >
        {children}
      </NavigationMotionContext.Provider>
    </MotionConfig>
  );
}

export function useNavigationMotion() {
  return useContext(NavigationMotionContext);
}
