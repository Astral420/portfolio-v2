"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { HardwareSpec } from "@/lib/data/about";

const VIEWPORT_MARGIN = 8;
const OFFSET = 8;

type Coords = {
  left: number;
  top: number;
  placement: "top" | "bottom";
};

function computeCoords(
  anchor: DOMRect,
  popup: DOMRect,
  preferredSide: "top" | "bottom",
  align: "center" | "start" | "end"
): Coords {
  let left = anchor.left + anchor.width / 2 - popup.width / 2;
  if (align === "start") left = anchor.left;
  if (align === "end") left = anchor.right - popup.width;

  const maxLeft = window.innerWidth - popup.width - VIEWPORT_MARGIN;
  left = Math.max(VIEWPORT_MARGIN, Math.min(left, maxLeft));

  const spaceAbove = anchor.top - VIEWPORT_MARGIN;
  const spaceBelow = window.innerHeight - anchor.bottom - VIEWPORT_MARGIN;

  let placement = preferredSide;
  if (preferredSide === "top" && spaceAbove < popup.height + OFFSET && spaceBelow > spaceAbove) {
    placement = "bottom";
  } else if (preferredSide === "bottom" && spaceBelow < popup.height + OFFSET && spaceAbove > spaceBelow) {
    placement = "top";
  }

  const rawTop =
    placement === "top"
      ? anchor.top - popup.height - OFFSET
      : anchor.bottom + OFFSET;
  const maxTop = window.innerHeight - popup.height - VIEWPORT_MARGIN;
  const top = Math.max(VIEWPORT_MARGIN, Math.min(rawTop, maxTop));

  return { left, top, placement };
}

export function SpecsHoverContent({
  title,
  specs,
  note,
}: {
  title: string;
  specs: HardwareSpec[];
  note?: string;
}) {
  return (
    <div className="hover-specs">
      <div className="hover-specs-title">{title}</div>
      <dl className="hover-specs-grid">
        {specs.map((spec) => (
          <div key={spec.label} className="hover-specs-row">
            <dt>{spec.label}</dt>
            <dd>{spec.value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="hover-specs-note">{note}</p>}
    </div>
  );
}

/**
 * Reusable portal HoverCard modeled 1:1 on ruu.by's elevated popup surface.
 * Opens on pointer hover and keyboard focus; escapes overflow:hidden ancestors.
 */
export function HoverCard({
  trigger,
  content,
  side = "top",
  align = "center",
  openDelay = 70,
  closeDelay = 90,
  className = "",
}: {
  trigger: ReactNode;
  content: ReactNode;
  side?: "top" | "bottom";
  align?: "center" | "start" | "end";
  openDelay?: number;
  closeDelay?: number;
  className?: string;
}) {
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleOpen = useCallback(() => {
    clearTimer();
    timerRef.current = setTimeout(() => setOpen(true), openDelay);
  }, [openDelay]);

  const scheduleClose = useCallback(() => {
    clearTimer();
    timerRef.current = setTimeout(() => setOpen(false), closeDelay);
  }, [closeDelay]);

  useEffect(() => clearTimer, []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !popupRef.current) {
      return;
    }
    const update = () => {
      if (!triggerRef.current || !popupRef.current) return;
      const anchor = triggerRef.current.getBoundingClientRect();
      const popup = popupRef.current.getBoundingClientRect();
      setCoords(computeCoords(anchor, popup, side, align));
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, side, align]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <span
        ref={triggerRef}
        className={`hover-card-trigger ${className}`.trim()}
        tabIndex={0}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType !== "touch") scheduleOpen();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") scheduleClose();
        }}
        onFocus={scheduleOpen}
        onBlur={scheduleClose}
        onClick={() => setOpen((prev) => !prev)}
      >
        {trigger}
      </span>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popupRef}
            id={id}
            role="tooltip"
            className="hover-card-popup"
            data-side={coords?.placement ?? side}
            data-ready={coords ? "true" : "false"}
            style={
              coords
                ? { left: `${coords.left}px`, top: `${coords.top}px` }
                : { left: "-9999px", top: "-9999px" }
            }
            onPointerEnter={clearTimer}
            onPointerLeave={scheduleClose}
          >
            {content}
          </div>,
          document.body
        )}
    </>
  );
}
