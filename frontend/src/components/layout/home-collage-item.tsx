"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { animate } from "framer-motion";
import { useNavigationMotion } from "@/components/layout/motion-provider";
import {
  HOME_COLLAGE_DURATION,
  HOME_COLLAGE_EASE,
  HOME_COLLAGE_STEP,
} from "@/lib/utils/motion";

/**
 * Sets `data-home-motion="active"` on `<main className="home-shell">` when
 * transitioning back to Home from any of the other 3 nav items on desktop
 * with reduced motion disabled, so Framer Motion owns the appearing animation
 * without fighting the baseline CSS `.rise-in` animation.
 */
export function HomeShell({ children }: { children: ReactNode }) {
  const { animationsEnabled, transitionKind } = useNavigationMotion();
  const isCollageAnimating = animationsEnabled && transitionKind === "sub-to-home";

  return (
    <main
      className="home-shell"
      data-home-motion={isCollageAnimating ? "active" : undefined}
    >
      {children}
    </main>
  );
}

/**
 * Wraps a Home collage card slot and plays a crisp, ana.sh-inspired
 * top-to-bottom staggered opacity fade-in when navigating back to Home.
 * When animations are disabled (mobile/tablet, reduced motion, initial load,
 * or MOTION_ENABLED = false), renders cleanly with no motion overhead.
 */
export function HomeCollageItem({
  order,
  className = "",
  children,
}: {
  order: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { animationsEnabled, transitionKind, transitionId } =
    useNavigationMotion();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !animationsEnabled || transitionKind !== "sub-to-home") return;

    const controls = animate(
      el,
      { opacity: [0, 1] },
      {
        duration: HOME_COLLAGE_DURATION,
        delay: order * HOME_COLLAGE_STEP,
        ease: HOME_COLLAGE_EASE,
      }
    );

    return () => {
      controls.stop();
      el.style.opacity = "";
    };
  }, [animationsEnabled, transitionKind, transitionId, order]);

  return (
    <div ref={ref} className={className || undefined}>
      {children}
    </div>
  );
}
