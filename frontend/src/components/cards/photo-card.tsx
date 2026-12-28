import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Camera } from "lucide-react";
import { SectionLabel } from "@/components/ui/section-label";

/**
 * Portrait photo card placed at the top-left of the center collage
 * (directly next to About Me and beneath the nav bar).
 * Clicking navigates directly to the full About Me page.
 */
export function PhotoCard() {
  return (
    <Link
      href="/about"
      className="photo-card photo-card-link rise-in"
      aria-label="Open About Me page"
    >
      <Image
        src="/me.jpg"
        alt="Portrait photo"
        fill
        priority
        quality={95}
        sizes="(max-width: 1023px) 100vw, 35vw"
        className="photo-card-img"
      />
      <div className="photo-card-filter" aria-hidden="true" />
      <div className="photo-card-scrim" aria-hidden="true" />
      <div className="photo-card-label">
        <SectionLabel icon={Camera} className="stage-label">
          Me
        </SectionLabel>
      </div>
      <span className="photo-card-arrow" aria-hidden="true">
        <ArrowUpRight strokeWidth={2.3} />
      </span>
    </Link>
  );
}
