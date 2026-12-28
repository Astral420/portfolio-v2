"use client";

import { useEffect, useState } from "react";

type TocItem = { id: string; heading: string; level: 2 | 3 };

const ACTIVE_OFFSET_PX = 140;

export function CaseToc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    if (items.length === 0) return;

    let rafId = 0;

    const updateActive = () => {
      rafId = 0;
      const scrollBottom = window.innerHeight + window.scrollY;
      const docHeight = document.documentElement.scrollHeight;

      if (docHeight > window.innerHeight && scrollBottom >= docHeight - 6) {
        setActive(items[items.length - 1].id);
        return;
      }

      let current = items[0].id;
      for (const item of items) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= ACTIVE_OFFSET_PX) {
          current = item.id;
        } else {
          break;
        }
      }
      setActive(current);
    };

    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateActive);
    };

    updateActive();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [items]);

  return (
    <nav aria-label="Contents" className="flex flex-col gap-2">
      <span className="toc-label">Contents</span>
      {items.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          className="toc-item"
          data-level={item.level}
          data-active={active === item.id}
          aria-current={active === item.id ? "location" : undefined}
          onClick={() => setActive(item.id)}
        >
          {item.heading}
        </a>
      ))}
    </nav>
  );
}
