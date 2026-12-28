/**
 * Global motion configuration for portfolio navigation & Home collage animations.
 *
 * Set MOTION_ENABLED to false to globally disable all Framer Motion transitions
 * and retain the baseline static/CSS behavior across every viewport.
 */
export const MOTION_ENABLED = true;

/** Desktop breakpoint aligned with Tailwind's `lg:` and `.home-grid` media query. */
export const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

/** Shared route helpers */
export function isHomePath(pathname: string): boolean {
  return pathname === "/";
}

export function isMusicPath(pathname: string): boolean {
  return pathname === "/music" || pathname.startsWith("/music/");
}

export type NavTransitionKind =
  | "none"
  | "home-to-sub"
  | "home-to-music"
  | "sub-to-home";

export function getNavTransitionKind(
  from: string | null,
  to: string
): NavTransitionKind {
  if (!from || from === to) return "none";

  const fromHome = isHomePath(from);
  const toHome = isHomePath(to);

  if (fromHome && !toHome) {
    return isMusicPath(to) ? "home-to-music" : "home-to-sub";
  }

  if (!fromHome && toHome) {
    return "sub-to-home";
  }

  // Transitioning between About / Music / Projects keeps current normal behavior
  return "none";
}

/**
 * Bouncish spring for the nav bar squeezing inward (Home -> About/Projects/Music)
 * and expanding back outward (About/Projects/Music -> Home).
 */
export const NAV_BOUNCE_SPRING = {
  type: "spring" as const,
  stiffness: 340,
  damping: 20,
  mass: 0.9,
};

/**
 * Home collage appearing animation modeled after ana.sh:
 * crisp, staggered top-to-bottom opacity fade-in with no layout shift.
 */
export const HOME_COLLAGE_EASE = [0.22, 1, 0.36, 1] as const;
export const HOME_COLLAGE_DURATION = 0.4;
export const HOME_COLLAGE_STEP = 0.055;

/** Event fired when the nav bar settles after a Framer Motion transition. */
export const NAV_SETTLED_EVENT = "nav-pill-settled";

/**
 * Freezing shiver motion played on the Home GitHub chart card when
 * navigating to `/#chart` from the About page.
 */
export const CHART_SHIVER_DELAY = HOME_COLLAGE_STEP * 5 + HOME_COLLAGE_DURATION;
export const CHART_SHIVER_DURATION = 0.62;
export const CHART_SHIVER_KEYFRAMES = {
  x: [0, -3.5, 3.5, -4, 4, -3, 3, -2.5, 2.5, -1.5, 1.5, -0.75, 0.75, 0],
  y: [0, 0.5, -0.5, 0.5, -0.5, 0.4, -0.4, 0.3, -0.3, 0, 0, 0, 0, 0],
  rotate: [0, -0.4, 0.4, -0.45, 0.45, -0.3, 0.3, -0.2, 0.2, -0.1, 0.1, 0, 0, 0],
};
