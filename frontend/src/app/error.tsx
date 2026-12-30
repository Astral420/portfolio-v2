"use client";

import Link from "next/link";
import { AlertTriangle, ArrowLeft, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="min-h-dvh flex items-center justify-center p-4 sm:p-6">
      <div className="bento-card rise-in w-full max-w-md p-6 sm:p-7 flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            style={{
              background: "var(--accent-soft)",
              color: "var(--accent-strong)",
            }}
            aria-hidden="true"
          >
            <AlertTriangle className="h-5 w-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <h1 className="page-title text-[22px]">Something went wrong</h1>
            <p className="mt-1.5 text-[14px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              An unexpected error interrupted this page. You can try again or head back home.
            </p>
            {error.digest && (
              <p className="mt-2 text-[12px] font-mono" style={{ color: "var(--text-muted)" }}>
                Ref: {error.digest}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="chip cursor-pointer transition-opacity hover:opacity-85"
            style={{
              background: "var(--accent)",
              color: "var(--text-inverse)",
              boxShadow: "none",
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" style={{ color: "currentColor" }} aria-hidden="true" />
            Try again
          </button>
          <Link href="/" className="chip transition-opacity hover:opacity-85">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back home
          </Link>
        </div>
      </div>
    </main>
  );
}
