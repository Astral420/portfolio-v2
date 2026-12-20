"use client";

import { useMemo, useSyncExternalStore } from "react";
import { MessageSquare, SendHorizontal } from "lucide-react";
import { SectionLabel } from "@/components/section-label";

type Message = { name: string; text: string; at: number };
type Seed = { name: string; text: string; ago: string };

/* Seeds carry pre-rendered relative labels so the prerendered shell needs no clock. */
const SEEDS: Seed[] = [
  {
    name: "nina",
    text: "The case studies read like actual engineering docs. Love the honesty in the trade-offs.",
    ago: "12d ago",
  },
  {
    name: "Anonymous",
    text: "How does CardFlow handle rotated card scans?",
    ago: "8d ago",
  },
  {
    name: "Anonymous",
    text: "KnockSense running the React UI off LittleFS is neat",
    ago: "5d ago",
  },
  {
    name: "spoil",
    text: "cardflow saved me hours of scanning",
    ago: "2d ago",
  },
  {
    name: "mara",
    text: "the Postgres + MongoDB split in JobSwipe makes sense",
    ago: "2d ago",
  },
  {
    name: "Anonymous",
    text: "what switches are on the Corsair K70?",
    ago: "1d ago",
  },
  {
    name: "d0",
    text: "clean portfolio, stay building",
    ago: "1d ago",
  },
];

const STORAGE_KEY = "mb-messages";
const BOARD_EVENT = "mb-update";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(BOARD_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BOARD_EVENT, callback);
  };
}

function getSnapshot(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function getServerSnapshot(): string {
  return "";
}

function timeAgo(at: number): string {
  const mins = Math.max(0, Math.floor((Date.now() - at) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function MessageBoardCard() {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const mine = useMemo<Message[]>(() => {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [raw]);

  const post = () => {
    const input = document.querySelector<HTMLInputElement>("#mb-input");
    const text = input?.value.trim() ?? "";
    if (!text) return;
    const msg: Message = { name: "you", text, at: Date.now() };
    const next = JSON.stringify([...mine, msg]);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage full or unavailable */
    }
    if (input) input.value = "";
    window.dispatchEvent(new Event(BOARD_EVENT));
    requestAnimationFrame(() => {
      document.getElementById("board-scroll")?.scrollTo({
        top: 999999,
        behavior: "smooth",
      });
    });
  };

  return (
    <div className="bento-card rise-in flex flex-col gap-2 flex-1 min-h-0" id="message-board">
      <SectionLabel icon={MessageSquare}>Message board</SectionLabel>

      <div className="board-scroll flex-1 min-h-0" id="board-scroll">
        {SEEDS.map((m, i) => (
          <div className="message-item" key={`seed-${i}`}>
            <div className="message-head">
              <span className="message-name">{m.name}</span>
              <span className="message-time">{m.ago}</span>
            </div>
            <p className="message-text">{m.text}</p>
          </div>
        ))}
        {mine.map((m, i) => (
          <div className="message-item" key={`mine-${m.at}-${i}`}>
            <div className="message-head">
              <span className="message-name">{m.name}</span>
              <span className="message-time">{timeAgo(m.at)}</span>
            </div>
            <p className="message-text">{m.text}</p>
          </div>
        ))}
      </div>

      <div className="message-input">
        <input
          id="mb-input"
          type="text"
          placeholder="Leave a message..."
          maxLength={200}
          onKeyDown={(e) => {
            if (e.key === "Enter") post();
          }}
          aria-label="Leave a message"
        />
        <button type="button" className="send-button" onClick={post} aria-label="Send message">
          <SendHorizontal strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
