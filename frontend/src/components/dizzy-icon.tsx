import type { SVGProps } from "react";

/**
 * Stroke-based dizzy face icon (😵) aligned with Lucide's 24x24 geometric
 * line weight and rounded caps/joins. Standard error indicator across the
 * music wall and GitHub contribution graph.
 */
export function DizzyFaceIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m7.8 8.2 2.4 2.4" />
      <path d="m10.2 8.2-2.4 2.4" />
      <path d="m13.8 8.2 2.4 2.4" />
      <path d="m16.2 8.2-2.4 2.4" />
      <circle cx="12" cy="15.8" r="1.75" />
    </svg>
  );
}
