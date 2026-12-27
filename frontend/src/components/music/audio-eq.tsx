"use client";

/**
 * Minimal 3-bar equalizer indicator using GPU-composited scaleY transforms.
 * Automatically stays static under prefers-reduced-motion.
 */
export function AudioEqBars({
  playing,
  className = "",
}: {
  playing: boolean;
  className?: string;
}) {
  return (
    <span
      className={`audio-eq${className ? ` ${className}` : ""}`}
      data-playing={playing ? "true" : "false"}
      aria-hidden="true"
    >
      <span className="audio-eq-bar" />
      <span className="audio-eq-bar" />
      <span className="audio-eq-bar" />
    </span>
  );
}
