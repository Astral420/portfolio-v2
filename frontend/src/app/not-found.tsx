import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <main className="min-h-dvh flex items-center justify-center p-4 sm:p-6">
      <div className="bento-card rise-in w-full max-w-md p-6 sm:p-8 flex flex-col gap-5">
        <div className="http-status-stack">
          <span className="http-status-code http-status-code-lg">404</span>
          <span className="http-status-meta http-status-meta-lg">Page Not Found</span>
        </div>

        <p className="text-[14px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          The page you&apos;re looking for doesn&apos;t exist or may have been moved.
        </p>

        <div>
          <Link
            href="/"
            className="chip transition-opacity hover:opacity-85"
            style={{
              background: "var(--accent)",
              color: "var(--text-inverse)",
              boxShadow: "none",
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" style={{ color: "currentColor" }} aria-hidden="true" />
            Back home
          </Link>
        </div>
      </div>
    </main>
  );
}
