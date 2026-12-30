"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowLeft,
  LoaderCircle,
  MessageSquare,
  RotateCcw,
  SendHorizontal,
  User,
} from "lucide-react";
import { SectionLabel } from "@/components/ui/section-label";
import {
  countRunes,
  DEFAULT_MESSAGES_LIMIT,
  fetchMessages,
  formatMessageTime,
  getMessagesStreamUrl,
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
  MessagesApiError,
  postMessage,
  sliceRunes,
  type BoardMessage,
} from "@/lib/api/messages-api";
import { isAbortError } from "@/lib/api/http";

type ComposerPhase = "message" | "deleting" | "typing-prompt" | "name";

const MESSAGE_PLACEHOLDER = "Leave a message...";
const NAME_PROMPT_PLACEHOLDER = "Your name? (optional)";
const DELETE_TICK_MS = 28;
const DELETE_PAUSE_MS = 120;
const TYPE_TICK_MS = 36;
const CLOCK_REFRESH_MS = 30_000;
const NEAR_BOTTOM_PX = 80;
const MAX_RETAINED_MESSAGES = 200;
const POST_COOLDOWN_MS = 5000;
const MAX_COOLDOWN_MS = 60_000;
const COOLDOWN_RING_RADIUS = 13;
const COOLDOWN_RING_CIRCUMFERENCE = 2 * Math.PI * COOLDOWN_RING_RADIUS;

function mergeMessages(
  existing: BoardMessage[],
  incoming: BoardMessage[]
): BoardMessage[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<number, BoardMessage>();
  for (const m of existing) byId.set(m.message_id, m);
  for (const m of incoming) byId.set(m.message_id, m);
  return Array.from(byId.values())
    .sort((a, b) => a.message_id - b.message_id)
    .slice(-MAX_RETAINED_MESSAGES);
}

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function MessageBoardCard() {
  const [messages, setMessages] = useState<BoardMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const [phase, setPhase] = useState<ComposerPhase>("message");
  const [inputValue, setInputValue] = useState("");
  const [pendingMessage, setPendingMessage] = useState("");
  const [promptText, setPromptText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cooldownDurationMs, setCooldownDurationMs] = useState(POST_COOLDOWN_MS);
  const [cooldownActive, setCooldownActive] = useState(false);
  const [cooldownNonce, setCooldownNonce] = useState(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const animTimeoutRef = useRef<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const didInitialScrollRef = useRef(false);

  const clearCooldownTimer = useCallback(() => {
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearCooldownTimer, [clearCooldownTimer]);

  const startCooldown = useCallback(
    (durationMs: number) => {
      const clamped = Math.min(MAX_COOLDOWN_MS, Math.max(1000, durationMs));
      clearCooldownTimer();
      setCooldownDurationMs(clamped);
      setCooldownActive(true);
      setCooldownNonce((n) => n + 1);
      cooldownTimerRef.current = window.setTimeout(() => {
        cooldownTimerRef.current = null;
        setCooldownActive(false);
      }, clamped);
    },
    [clearCooldownTimer]
  );

  const clearAnimTimer = useCallback(() => {
    if (animTimerRef.current !== null) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (animTimeoutRef.current !== null) {
      window.clearTimeout(animTimeoutRef.current);
      animTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearAnimTimer, [clearAnimTimer]);

  // Keep relative timestamps fresh without reloading, and defer the initial
  // clock read out of render so Next.js can prerender the route cleanly.
  useEffect(() => {
    const syncClock = () => setNowMs(Date.now());
    const initId = window.setTimeout(syncClock, 0);
    const intervalId = window.setInterval(syncClock, CLOCK_REFRESH_MS);
    return () => {
      window.clearTimeout(initId);
      window.clearInterval(intervalId);
    };
  }, []);

  // Load newest messages from the Go backend proxy.
  useEffect(() => {
    const controller = new AbortController();

    fetchMessages({ limit: DEFAULT_MESSAGES_LIMIT, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setMessages((prev) => mergeMessages(prev, res.messages));
        setNextBefore(res.next_before);
        setLoadError(null);
        setNowMs(Date.now());
        if (!didInitialScrollRef.current) {
          didInitialScrollRef.current = true;
          requestAnimationFrame(() => {
            const el = scrollRef.current;
            if (el) el.scrollTop = el.scrollHeight;
          });
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (isAbortError(err)) return;
        setLoadError(
          err instanceof MessagesApiError
            ? err.message
            : "Could not load messages."
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reloadNonce]);

  // Subscribe to live message broadcasts over SSE.
  useEffect(() => {
    const es = new EventSource(getMessagesStreamUrl());
    let disconnected = false;
    let catchUpController: AbortController | null = null;

    const onMessage = (event: MessageEvent<string>) => {
      try {
        const msg = JSON.parse(event.data) as BoardMessage;
        if (typeof msg?.message_id !== "number") return;
        const shouldStick = scrollRef.current
          ? isNearBottom(scrollRef.current)
          : false;
        setMessages((prev) => mergeMessages(prev, [msg]));
        setNowMs(Date.now());
        if (shouldStick) {
          requestAnimationFrame(() => {
            const el = scrollRef.current;
            if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
          });
        }
      } catch {
        // Ignore malformed SSE payloads.
      }
    };

    const onDelete = (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as { message_id?: unknown };
        if (typeof data?.message_id !== "number") return;
        const deletedId = data.message_id;
        setMessages((prev) => prev.filter((m) => m.message_id !== deletedId));
      } catch {
        // Ignore malformed SSE delete payloads.
      }
    };

    const onError = () => {
      disconnected = true;
    };

    const onOpen = () => {
      if (!disconnected) return;
      disconnected = false;
      catchUpController?.abort();
      const controller = new AbortController();
      catchUpController = controller;
      fetchMessages({ limit: DEFAULT_MESSAGES_LIMIT, signal: controller.signal })
        .then((res) => {
          if (controller.signal.aborted) return;
          setMessages((prev) => mergeMessages(prev, res.messages));
          setNowMs(Date.now());
        })
        .catch(() => {
          // Best-effort catch-up on reconnect.
        });
    };

    es.addEventListener("message", onMessage as EventListener);
    es.addEventListener("delete", onDelete as EventListener);
    es.addEventListener("error", onError);
    es.addEventListener("open", onOpen);
    return () => {
      catchUpController?.abort();
      es.removeEventListener("message", onMessage as EventListener);
      es.removeEventListener("delete", onDelete as EventListener);
      es.removeEventListener("error", onError);
      es.removeEventListener("open", onOpen);
      es.close();
    };
  }, []);

  const retryLoad = () => {
    setLoading(true);
    setLoadError(null);
    setReloadNonce((n) => n + 1);
  };

  const loadOlder = async () => {
    if (loadingMore || nextBefore === null) return;
    setLoadingMore(true);
    setSubmitError(null);
    const el = scrollRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    const prevScrollTop = el?.scrollTop ?? 0;
    try {
      const res = await fetchMessages({
        limit: DEFAULT_MESSAGES_LIMIT,
        before: nextBefore,
      });
      setMessages((prev) => mergeMessages(prev, res.messages));
      setNextBefore(res.next_before);
      requestAnimationFrame(() => {
        const current = scrollRef.current;
        if (current) {
          current.scrollTop =
            current.scrollHeight - prevScrollHeight + prevScrollTop;
        }
      });
    } catch (err: unknown) {
      setSubmitError(
        err instanceof MessagesApiError
          ? err.message
          : "Could not load older messages."
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const startPromptTypewriter = useCallback(() => {
    clearAnimTimer();
    const runes = Array.from(NAME_PROMPT_PLACEHOLDER);
    let idx = 0;
    setPhase("typing-prompt");
    setPromptText("");

    animTimerRef.current = window.setInterval(() => {
      idx += 1;
      setPromptText(runes.slice(0, idx).join(""));
      if (idx >= runes.length) {
        clearAnimTimer();
        setPhase("name");
      }
    }, TYPE_TICK_MS);
  }, [clearAnimTimer]);

  const beginNameStep = useCallback(
    (rawText: string, trimmedMessage: string) => {
      clearAnimTimer();
      setSubmitError(null);
      setPendingMessage(trimmedMessage);

      if (prefersReducedMotion()) {
        setInputValue("");
        setPromptText(NAME_PROMPT_PLACEHOLDER);
        setPhase("name");
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }

      const totalRunes = countRunes(rawText);
      const step = totalRunes > 60 ? Math.ceil(totalRunes / 45) : 1;
      let remaining = totalRunes;
      setPhase("deleting");
      requestAnimationFrame(() => inputRef.current?.focus());

      animTimerRef.current = window.setInterval(() => {
        remaining = Math.max(0, remaining - step);
        setInputValue(sliceRunes(rawText, remaining));
        if (remaining === 0) {
          clearAnimTimer();
          setPromptText("");
          animTimeoutRef.current = window.setTimeout(() => {
            animTimeoutRef.current = null;
            startPromptTypewriter();
            requestAnimationFrame(() => inputRef.current?.focus());
          }, DELETE_PAUSE_MS);
        }
      }, DELETE_TICK_MS);
    },
    [clearAnimTimer, startPromptTypewriter]
  );

  const editPendingMessage = useCallback(() => {
    if (submitting) return;
    clearAnimTimer();
    setSubmitError(null);
    setInputValue(pendingMessage);
    setPendingMessage("");
    setPromptText("");
    setPhase("message");
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [clearAnimTimer, pendingMessage, submitting]);

  const submitMessage = useCallback(
    async (rawName: string) => {
      if (submitting || cooldownActive) return;
      const body = pendingMessage.trim();
      if (!body) {
        editPendingMessage();
        return;
      }

      const trimmedName = rawName.trim();
      if (countRunes(trimmedName) > MAX_NAME_LENGTH) {
        setSubmitError(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`);
        return;
      }

      clearAnimTimer();
      setSubmitting(true);
      setSubmitError(null);

      try {
        const created = await postMessage({
          name: trimmedName || null,
          message_body: body,
        });
        setMessages((prev) => mergeMessages(prev, [created]));
        setNowMs(Date.now());
        setInputValue("");
        setPendingMessage("");
        setPromptText("");
        setPhase("message");
        startCooldown(POST_COOLDOWN_MS);
        requestAnimationFrame(() => {
          const el = scrollRef.current;
          if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
          inputRef.current?.focus();
        });
      } catch (err: unknown) {
        if (err instanceof MessagesApiError && err.status === 429 && err.retryAfterSec) {
          startCooldown(Math.min(MAX_COOLDOWN_MS, err.retryAfterSec * 1000));
        }
        setSubmitError(
          err instanceof MessagesApiError
            ? err.message
            : "Could not send message."
        );
      } finally {
        setSubmitting(false);
      }
    },
    [clearAnimTimer, cooldownActive, editPendingMessage, pendingMessage, startCooldown, submitting]
  );

  const handleAction = () => {
    if (submitting || phase === "deleting" || cooldownActive) return;

    if (phase === "message") {
      const trimmed = inputValue.trim();
      if (!trimmed) return;
      if (countRunes(trimmed) > MAX_MESSAGE_LENGTH) {
        setSubmitError(
          `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`
        );
        return;
      }
      beginNameStep(inputValue, trimmed);
      return;
    }

    void submitMessage(inputValue);
  };

  const handleInputChange = (next: string) => {
    if (phase === "deleting") return;
    if (phase === "typing-prompt") {
      clearAnimTimer();
      setPromptText(NAME_PROMPT_PLACEHOLDER);
      setPhase("name");
    }
    if (submitError) setSubmitError(null);
    setInputValue(next);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAction();
      return;
    }
    if (
      e.key === "Escape" &&
      (phase === "name" || phase === "typing-prompt" || phase === "deleting")
    ) {
      e.preventDefault();
      editPendingMessage();
    }
  };

  const isNameStep =
    phase === "deleting" || phase === "typing-prompt" || phase === "name";
  const currentCount = countRunes(inputValue);
  const currentLimit = isNameStep ? MAX_NAME_LENGTH : MAX_MESSAGE_LENGTH;
  const showCount =
    phase === "name"
      ? currentCount >= 18
      : phase === "message"
        ? currentCount >= 200
        : false;
  const placeholder =
    phase === "deleting"
      ? ""
      : phase === "typing-prompt"
        ? promptText
        : phase === "name"
          ? NAME_PROMPT_PLACEHOLDER
          : MESSAGE_PLACEHOLDER;

  return (
    <div
      className="bento-card rise-in flex flex-col gap-2 flex-1 min-h-0"
      id="message-board"
    >
      <SectionLabel icon={MessageSquare}>Message board</SectionLabel>

      <div className="board-scroll flex-1 min-h-0" id="board-scroll" ref={scrollRef}>
        {loading && messages.length === 0 ? (
          <>
            {[0, 1, 2].map((i) => (
              <div className="mb-skeleton" key={`skel-${i}`} aria-hidden="true">
                <div className="mb-skeleton-line" style={{ width: "36%" }} />
                <div className="mb-skeleton-line" style={{ width: `${78 - i * 12}%` }} />
              </div>
            ))}
          </>
        ) : loadError && messages.length === 0 ? (
          <div className="mb-state" role="status">
            <span>{loadError}</span>
            <button type="button" className="mb-load-more" onClick={retryLoad}>
              <RotateCcw width={11} height={11} aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="mb-state">
            <span>No messages yet — leave the first one.</span>
          </div>
        ) : (
          <>
            {nextBefore !== null && (
              <button
                type="button"
                className="mb-load-more"
                onClick={() => void loadOlder()}
                disabled={loadingMore}
              >
                {loadingMore && (
                  <LoaderCircle
                    width={11}
                    height={11}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                {loadingMore ? "Loading..." : "Load older"}
              </button>
            )}

            {messages.map((m) => (
              <div className="message-item" key={m.message_id}>
                <div className="message-head">
                  <span
                    className="message-name"
                    data-anonymous={m.name ? undefined : "true"}
                  >
                    {m.name ?? "Anonymous"}
                  </span>
                  <span className="message-time">
                    {nowMs === null ? "" : formatMessageTime(m.created_at, nowMs)}
                  </span>
                </div>
                <p className="message-text">{m.message_body}</p>
              </div>
            ))}
          </>
        )}
      </div>

      <div className="mb-composer">
        {isNameStep && (
          <div className="mb-step-row" role="status" aria-live="polite">
            <span className="mb-step-hint">
              <span className="mb-step-text">
                {phase === "deleting"
                  ? "Name next..."
                  : "Optional — leave blank for Anonymous"}
              </span>
            </span>
            <span className="mb-step-actions">
              {showCount && (
                <span
                  className="mb-step-count"
                  data-over={currentCount > currentLimit ? "true" : undefined}
                >
                  {currentCount}/{currentLimit}
                </span>
              )}
              <button
                type="button"
                className="mb-step-edit"
                onClick={editPendingMessage}
                disabled={submitting}
              >
                <ArrowLeft width={11} height={11} aria-hidden="true" />
                Edit
              </button>
            </span>
          </div>
        )}

        {!isNameStep && showCount && (
          <div className="mb-step-row">
            <span className="mb-step-text" />
            <span
              className="mb-step-count"
              data-over={currentCount > currentLimit ? "true" : undefined}
            >
              {currentCount}/{currentLimit}
            </span>
          </div>
        )}

        {submitError && (
          <div className="mb-error" role="alert">
            <span>{submitError}</span>
            <button
              type="button"
              className="mb-error-dismiss"
              onClick={() => setSubmitError(null)}
              aria-label="Dismiss error"
            >
              Dismiss
            </button>
          </div>
        )}

        <div
          className="message-input"
          data-phase={phase}
          data-name-step={phase === "typing-prompt" || phase === "name" ? "true" : undefined}
        >
          {(phase === "typing-prompt" || phase === "name") && (
            <span className="mb-name-icon" aria-hidden="true">
              <User strokeWidth={2.2} />
            </span>
          )}
          <input
            ref={inputRef}
            id="mb-input"
            type="text"
            value={inputValue}
            readOnly={phase === "deleting" || submitting}
            placeholder={placeholder}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label={
              isNameStep
                ? "Your name (optional, leave blank to post anonymously)"
                : "Leave a message"
            }
          />
          <button
            type="button"
            className="send-button"
            onClick={handleAction}
            disabled={submitting || phase === "deleting" || cooldownActive}
            data-cooldown={cooldownActive ? "true" : undefined}
            style={
              cooldownActive
                ? ({ "--cooldown-ms": `${cooldownDurationMs}ms` } as CSSProperties)
                : undefined
            }
            aria-label={
              cooldownActive
                ? "Please wait before sending another message"
                : isNameStep
                  ? "Post message"
                  : "Continue to name"
            }
          >
            {cooldownActive && !submitting && (
              <svg
                key={cooldownNonce}
                className="send-cooldown-ring"
                viewBox="0 0 32 32"
                aria-hidden="true"
              >
                <circle
                  className="send-cooldown-ring-track"
                  cx="16"
                  cy="16"
                  r={COOLDOWN_RING_RADIUS}
                />
                <circle
                  className="send-cooldown-ring-progress"
                  cx="16"
                  cy="16"
                  r={COOLDOWN_RING_RADIUS}
                  strokeDasharray={COOLDOWN_RING_CIRCUMFERENCE}
                />
              </svg>
            )}
            {submitting ? (
              <LoaderCircle className="animate-spin" strokeWidth={2.2} />
            ) : (
              <SendHorizontal strokeWidth={2.4} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
