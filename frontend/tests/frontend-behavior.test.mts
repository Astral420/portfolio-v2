import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { squarify } from "@/components/music/treemap";
import { fetchContributions, GitHubApiError } from "@/lib/api/github-api";
import { ApiError, httpStatusLabel, isAbortError } from "@/lib/api/http";
import {
  countRunes,
  formatMessageTime,
  getMessagesStreamUrl,
  parseMessageTimestamp,
  sliceRunes,
} from "@/lib/api/messages-api";
import {
  fetchTrackPreview,
  getCachedPreview,
  getNowPlayingStreamUrl,
  isSpotifyImageUrl,
  isValidImageUrl,
} from "@/lib/api/music-api";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Frontend characterization tests", () => {
  it("messages-api rune counting, slicing, and timestamp parsing", () => {
    assert.equal(countRunes("hello"), 5);
    assert.equal(countRunes("café"), 4);
    assert.equal(countRunes("🎵👍🏽"), 3);
    assert.equal(sliceRunes("🎵abc", 2), "🎵a");
    assert.equal(sliceRunes("café", 3), "caf");

    const sqliteTs = parseMessageTimestamp("2026-12-30 12:00:00");
    assert.equal(sqliteTs, Date.parse("2026-12-30T12:00:00Z"));
    assert.equal(
      parseMessageTimestamp("2026-12-30T12:00:00Z"),
      Date.parse("2026-12-30T12:00:00Z")
    );
    assert.equal(parseMessageTimestamp(""), null);
    assert.equal(parseMessageTimestamp("not-a-date"), null);

    const nowMs = Date.parse("2026-12-30T12:05:00Z");
    assert.equal(formatMessageTime("2026-12-30 12:00:00", nowMs), "5m ago");
    assert.equal(formatMessageTime("2026-12-30 12:04:45", nowMs), "just now");
    assert.equal(formatMessageTime("", nowMs), "");
  });

  it("music-api image URL validation and preview caching", async () => {
    assert.equal(isValidImageUrl("https://i.scdn.co/image/abc"), true);
    assert.equal(isValidImageUrl("http://example.com/a.jpg"), true);
    assert.equal(isValidImageUrl("/me.jpg"), true);
    assert.equal(isValidImageUrl("javascript:alert(1)"), false);
    assert.equal(isValidImageUrl(null), false);

    assert.equal(isSpotifyImageUrl("https://i.scdn.co/image/abc123"), true);
    assert.equal(isSpotifyImageUrl("http://i.scdn.co/image/abc123"), false);
    assert.equal(isSpotifyImageUrl("https://i.scdn.co/other/abc123"), false);
    assert.equal(isSpotifyImageUrl("https://evil.example/image/abc123"), false);
    assert.equal(isSpotifyImageUrl("not-a-url"), false);

    const nowSec = Math.floor(Date.now() / 1000);
    let calls = 0;

    globalThis.fetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({
          track_id: "track-hit",
          preview_url: "https://cdnt-preview.dzcdn.net/hit.mp3",
          expires_at: nowSec + 600,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    assert.equal(await fetchTrackPreview("track-hit"), "https://cdnt-preview.dzcdn.net/hit.mp3");
    assert.equal(await fetchTrackPreview("track-hit"), "https://cdnt-preview.dzcdn.net/hit.mp3");
    assert.equal(calls, 1);

    // Expired entry is evicted cleanly.
    globalThis.fetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({
          track_id: "track-expired",
          preview_url: "https://cdnt-preview.dzcdn.net/old.mp3",
          expires_at: nowSec - 10,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;
    await fetchTrackPreview("track-expired");
    assert.deepEqual(getCachedPreview("track-expired"), { hit: false, url: null });

    // 404 is cached as null miss.
    calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    assert.equal(await fetchTrackPreview("track-404"), null);
    assert.equal(await fetchTrackPreview("track-404"), null);
    assert.equal(calls, 1);
  });

  it("github-api normalizes payload and wraps errors as GitHubApiError", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          total: 12.6,
          cells: [
            { date: "2026-01-01", count: 0, level: -1 },
            { date: "2026-01-02", count: 2, level: 9 },
            { date: "2026-01-03", count: 5 },
            { date: "2026-01-04", count: 8 },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as typeof fetch;

    const data = await fetchContributions();
    assert.equal(data.total, 13);
    assert.deepEqual(data.cells, [
      { date: "2026-01-01", count: 0, level: 0 },
      { date: "2026-01-02", count: 2, level: 3 },
      { date: "2026-01-03", count: 5, level: 2 },
      { date: "2026-01-04", count: 8, level: 3 },
    ]);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "down" }), {
        status: 502,
        statusText: "Bad Gateway",
      })) as typeof fetch;
    await assert.rejects(() => fetchContributions(), (err: unknown) => {
      return err instanceof GitHubApiError && err.status === 502;
    });
  });

  it("http helpers map status labels, detect abort errors, and construct ApiError", () => {
    assert.equal(httpStatusLabel(429), "Too Many Requests");
    assert.equal(httpStatusLabel(503), "Service Unavailable");
    assert.equal(httpStatusLabel(null), "Connection Lost");
    assert.equal(httpStatusLabel(418, "Teapot"), "Teapot");

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    assert.equal(isAbortError(abortErr), true);
    assert.equal(isAbortError(new Error("other")), false);

    const apiErr = new ApiError(404);
    assert.equal(apiErr.status, 404);
    assert.equal(apiErr.statusLabel, "Not Found");
  });

  it("treemap squarify produces bounded rects for valid inputs and zeros for empty/zero inputs", () => {
    const rects = squarify([10, 5, 3, 2], 400, 300, 6);
    assert.equal(rects.length, 4);
    for (const r of rects) {
      assert.ok(r.x >= 0 && r.y >= 0, `negative origin: ${JSON.stringify(r)}`);
      assert.ok(r.w > 0 && r.h > 0, `non-positive size: ${JSON.stringify(r)}`);
      assert.ok(r.x + r.w <= 400.01 && r.y + r.h <= 300.01, `out of bounds: ${JSON.stringify(r)}`);
    }

    assert.deepEqual(squarify([], 400, 300), []);
    assert.deepEqual(squarify([0, 0], 400, 300), [
      { x: 0, y: 0, w: 0, h: 0 },
      { x: 0, y: 0, w: 0, h: 0 },
    ]);
  });

  it("SSE stream URL helpers default to same-origin /api and honor NEXT_PUBLIC_SSE_BASE_URL", () => {
    const prev = process.env.NEXT_PUBLIC_SSE_BASE_URL;
    try {
      delete process.env.NEXT_PUBLIC_SSE_BASE_URL;
      assert.equal(getMessagesStreamUrl(), "/api/messages/stream");
      assert.equal(getNowPlayingStreamUrl(), "/api/music/now-playing");

      process.env.NEXT_PUBLIC_SSE_BASE_URL = "https://api.rogcore.is-a.dev///";
      assert.equal(getMessagesStreamUrl(), "https://api.rogcore.is-a.dev/messages/stream");
      assert.equal(getNowPlayingStreamUrl(), "https://api.rogcore.is-a.dev/music/now-playing");
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SSE_BASE_URL;
      else process.env.NEXT_PUBLIC_SSE_BASE_URL = prev;
    }
  });
});

describe("Frontend audit-finding regression tests (expected failures on baseline)", () => {
  it("M1: next.config.ts sets security headers, CSP, and disables X-Powered-By", async () => {
    const configUrl = new URL("../next.config.ts", import.meta.url).href;
    const mod = (await import(configUrl)) as {
      default: {
        poweredByHeader?: boolean;
        headers?: () => Promise<
          Array<{ source: string; headers: Array<{ key: string; value: string }> }>
        >;
      };
    };
    const cfg = mod.default;

    assert.equal(cfg.poweredByHeader, false, "expected poweredByHeader: false");
    assert.equal(typeof cfg.headers, "function", "expected headers() function in next.config.ts");

    const rules = await cfg.headers!();
    const headerMap = new Map<string, string>();
    for (const rule of rules) {
      for (const h of rule.headers) {
        headerMap.set(h.key.toLowerCase(), h.value);
      }
    }

    for (const required of [
      "strict-transport-security",
      "x-content-type-options",
      "referrer-policy",
      "permissions-policy",
      "content-security-policy",
    ]) {
      assert.ok(headerMap.has(required), `missing security header: ${required}`);
    }
    assert.equal(headerMap.get("x-content-type-options"), "nosniff");
    const csp = headerMap.get("content-security-policy") ?? "";
    assert.ok(csp.includes("frame-ancestors 'none'"), `CSP missing frame-ancestors 'none': ${csp}`);
    assert.ok(csp.includes("i.scdn.co"), `CSP missing i.scdn.co: ${csp}`);
    assert.ok(/media-src[^;]*(dzcdn\.net|deezer)/i.test(csp), `CSP missing Deezer CDN in media-src: ${csp}`);
  });

  it("L5: ProjectsCard does not bundle full case-study prose", () => {
    const src = fs.readFileSync(
      path.join(frontendRoot, "src/components/cards/projects-card.tsx"),
      "utf8"
    );
    assert.doesNotMatch(
      src,
      /from\s+["']@\/lib\/data\/projects["']/,
      "ProjectsCard should receive card summary props from a server component instead of importing full projects data"
    );
  });

  it("L8: SEO metadata and error/not-found routes exist", () => {
    for (const rel of [
      "src/app/error.tsx",
      "src/app/not-found.tsx",
      "src/app/robots.ts",
      "src/app/sitemap.ts",
    ]) {
      assert.ok(
        fs.existsSync(path.join(frontendRoot, rel)),
        `missing App Router file: ${rel}`
      );
    }
    const layout = fs.readFileSync(path.join(frontendRoot, "src/app/layout.tsx"), "utf8");
    assert.match(layout, /openGraph/, "layout.tsx missing openGraph metadata");
    assert.match(layout, /twitter/, "layout.tsx missing twitter metadata");
  });

  it("L9: layout.tsx uses local fonts instead of next/font/google", () => {
    const layout = fs.readFileSync(path.join(frontendRoot, "src/app/layout.tsx"), "utf8");
    assert.doesNotMatch(layout, /next\/font\/google/, "layout.tsx should not depend on next/font/google");
    assert.match(layout, /next\/font\/local/, "layout.tsx should import fonts from next/font/local");
  });

  it("L10: MessageBoardCard bounds retained client-side messages", () => {
    const src = fs.readFileSync(
      path.join(frontendRoot, "src/components/cards/message-board-card.tsx"),
      "utf8"
    );
    const fnMatch = src.match(/function mergeMessages[\s\S]*?\n\}/);
    assert.ok(fnMatch, "mergeMessages function not found");
    assert.match(
      fnMatch[0],
      /\.slice\(-/,
      "mergeMessages should cap retained client-side messages (e.g. .slice(-MAX_...))"
    );
  });
});
