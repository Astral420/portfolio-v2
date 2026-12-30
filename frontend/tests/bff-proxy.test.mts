import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { GET as getContributions } from "@/app/api/github/contributions/route";
import { GET as getMessages, POST as postMessages } from "@/app/api/messages/route";
import { GET as getMessagesStream } from "@/app/api/messages/stream/route";
import { GET as getAlbums } from "@/app/api/music/albums/route";
import { GET as getArtists } from "@/app/api/music/artists/route";
import { GET as getRecent } from "@/app/api/music/recent/route";
import { getBackendApiBaseUrl } from "@/lib/server/backend-proxy";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, "../../backend");

type BackendInstance = {
  baseUrl: string;
  proc: ChildProcess;
  stop: () => Promise<void>;
};

const TEST_BFF_SECRET = "test-bff-shared-secret-0123456789abcdef";

let tmpDir = "";
let serverBin = "";
let primaryBackend: BackendInstance;
let originalApiBaseUrl: string | undefined;
let originalBffSecret: string | undefined;

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("failed to allocate port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // Server still starting.
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Backend at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

async function startBackend(name: string): Promise<BackendInstance> {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dbPath = path.join(tmpDir, `${name}.db`);

  const proc = spawn(serverBin, [], {
    cwd: tmpDir,
    env: {
      ...process.env,
      ADDR: `127.0.0.1:${port}`,
      DATABASE_PATH: dbPath,
      MUSIC_LOGIN_SECRET: "test-admin-secret-0123456789abcdef",
      BFF_SHARED_SECRET: TEST_BFF_SECRET,
      CORS_ALLOWED_ORIGINS: "http://localhost:3000",
    },
    stdio: "ignore",
  });

  await waitForHealth(baseUrl);

  const stop = async () => {
    if (proc.exitCode !== null || proc.killed) return;
    proc.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        proc.kill("SIGKILL");
        resolve();
      }, 2000);
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };

  return { baseUrl, proc, stop };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "portfolio-bff-test-"));
  serverBin = path.join(tmpDir, "server");
  execFileSync("go", ["build", "-o", serverBin, "./cmd/server"], {
    cwd: backendDir,
    stdio: "pipe",
  });

  originalApiBaseUrl = process.env.API_BASE_URL;
  originalBffSecret = process.env.BFF_SHARED_SECRET;
  primaryBackend = await startBackend("primary");
  process.env.API_BASE_URL = primaryBackend.baseUrl;
  process.env.BFF_SHARED_SECRET = TEST_BFF_SECRET;
});

after(async () => {
  if (originalApiBaseUrl === undefined) {
    delete process.env.API_BASE_URL;
  } else {
    process.env.API_BASE_URL = originalApiBaseUrl;
  }
  if (originalBffSecret === undefined) {
    delete process.env.BFF_SHARED_SECRET;
  } else {
    process.env.BFF_SHARED_SECRET = originalBffSecret;
  }
  await primaryBackend?.stop();
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe("BFF-to-Go characterization tests", () => {
  it("BFF /api/messages GET and POST round-trip and validation", async () => {
    const badType = await postMessages(
      new NextRequest("http://localhost:3000/api/messages", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "hello",
      })
    );
    assert.equal(badType.status, 415);

    const tooLargeHeader = await postMessages(
      new NextRequest("http://localhost:3000/api/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "5000",
        },
        body: JSON.stringify({ message_body: "small" }),
      })
    );
    assert.equal(tooLargeHeader.status, 413);

    const oversizedBody = JSON.stringify({ message_body: "x".repeat(5000) });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(oversizedBody));
        controller.close();
      },
    });
    const tooLargeStream = await postMessages(
      new NextRequest("http://localhost:3000/api/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: stream,
        duplex: "half",
      })
    );
    assert.equal(tooLargeStream.status, 413);

    const createdRes = await postMessages(
      new NextRequest("http://localhost:3000/api/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "BFF", message_body: "round-trip ok" }),
      })
    );
    assert.equal(createdRes.status, 201);
    const created = (await createdRes.json()) as {
      message_id: number;
      name: string | null;
      message_body: string;
    };
    assert.equal(created.name, "BFF");
    assert.equal(created.message_body, "round-trip ok");

    const listRes = await getMessages(
      new NextRequest("http://localhost:3000/api/messages?limit=5")
    );
    assert.equal(listRes.status, 200);
    const list = (await listRes.json()) as {
      messages: Array<{ message_id: number; message_body: string }>;
    };
    assert.ok(list.messages.some((m) => m.message_id === created.message_id));
  });

  it("BFF /api/messages/stream proxies live SSE broadcasts and aborts cleanly", async () => {
    const controller = new AbortController();
    const res = await getMessagesStream(
      new NextRequest("http://localhost:3000/api/messages/stream", {
        signal: controller.signal,
      })
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/event-stream/);
    assert.ok(res.body);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    // Read initial ": connected" chunk so subscriber is registered.
    const first = await reader.read();
    assert.equal(first.done, false);

    const postRes = await postMessages(
      new NextRequest("http://localhost:3000/api/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message_body: "hello-sse-bff" }),
      })
    );
    assert.equal(postRes.status, 201);

    let received = decoder.decode(first.value, { stream: true });
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !received.includes("hello-sse-bff")) {
      const next = await reader.read();
      if (next.done) break;
      received += decoder.decode(next.value, { stream: true });
    }

    controller.abort();
    await reader.cancel().catch(() => {});

    assert.ok(received.includes("event: message"), `missing event: message in ${received}`);
    assert.ok(received.includes("hello-sse-bff"), `missing broadcast payload in ${received}`);
  });

  it("BFF /api/music/{recent,albums,artists} proxy 200 JSON arrays", async () => {
    for (const [label, fn, url] of [
      ["recent", getRecent, "http://localhost:3000/api/music/recent"],
      ["albums", getAlbums, "http://localhost:3000/api/music/albums"],
      ["artists", getArtists, "http://localhost:3000/api/music/artists"],
    ] as const) {
      const res = await fn(new NextRequest(url));
      assert.equal(res.status, 200, `${label} status`);
      assert.deepEqual(await res.json(), [], `${label} body`);
    }
  });

  it("BFF /api/github/contributions returns 502 when unreachable and preserves Cache-Control on 200", async () => {
    const prev = process.env.GITHUB_API_BASE_URL;
    const deadPort = await getFreePort();
    let mockSrv: http.Server | undefined;

    try {
      process.env.GITHUB_API_BASE_URL = `http://127.0.0.1:${deadPort}`;
      const downRes = await getContributions(
        new NextRequest("http://localhost:3000/api/github/contributions")
      );
      assert.equal(downRes.status, 502);
      const downBody = (await downRes.json()) as { error?: string };
      assert.ok(downBody.error);

      mockSrv = http.createServer((_req, res) => {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=123, stale-while-revalidate=456",
        });
        res.end(JSON.stringify({ total: 10, cells: [] }));
      });
      await new Promise<void>((resolve) => mockSrv!.listen(0, "127.0.0.1", resolve));
      const addr = mockSrv.address();
      assert.ok(addr && typeof addr !== "string");
      process.env.GITHUB_API_BASE_URL = `http://127.0.0.1:${addr.port}`;

      const okRes = await getContributions(
        new NextRequest("http://localhost:3000/api/github/contributions")
      );
      assert.equal(okRes.status, 200);
      assert.equal(
        okRes.headers.get("cache-control"),
        "public, max-age=123, stale-while-revalidate=456"
      );
      assert.deepEqual(await okRes.json(), { total: 10, cells: [] });
    } finally {
      if (mockSrv) {
        await new Promise<void>((resolve) => mockSrv!.close(() => resolve()));
      }
      if (prev === undefined) {
        delete process.env.GITHUB_API_BASE_URL;
      } else {
        process.env.GITHUB_API_BASE_URL = prev;
      }
    }
  });

  it("H1 anti-spoofing invariant: direct requests to Go with spoofed X-Forwarded-For cannot bypass rate limit", async () => {
    const fresh = await startBackend("direct-spoof");
    try {
      const statuses: number[] = [];
      for (let i = 1; i <= 12; i++) {
        const res = await fetch(`${fresh.baseUrl}/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `203.0.113.${i}`,
            "x-real-ip": `203.0.113.${i}`,
          },
          body: JSON.stringify({ message_body: `direct-${i}` }),
        });
        statuses.push(res.status);
      }
      assert.deepEqual(
        statuses,
        [201, 201, 201, 201, 201, 201, 201, 201, 201, 201, 429, 429]
      );
    } finally {
      await fresh.stop();
    }
  });
});

describe("BFF-to-Go security regression tests (expected failures on baseline)", () => {
  it("H1: 12 distinct visitors behind BFF receive independent rate-limit buckets", async () => {
    const fresh = await startBackend("h1-bff");
    const prev = process.env.API_BASE_URL;
    process.env.API_BASE_URL = fresh.baseUrl;
    try {
      const statuses: number[] = [];
      for (let i = 1; i <= 12; i++) {
        const res = await postMessages(
          new NextRequest("http://localhost:3000/api/messages", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-forwarded-for": `203.0.113.${i}`,
            },
            body: JSON.stringify({ message_body: `visitor-${i}` }),
          })
        );
        statuses.push(res.status);
      }
      assert.deepEqual(
        statuses,
        Array(12).fill(201),
        `expected 12 independent 201 responses, got ${JSON.stringify(statuses)}`
      );
    } finally {
      if (prev === undefined) {
        delete process.env.API_BASE_URL;
      } else {
        process.env.API_BASE_URL = prev;
      }
      await fresh.stop();
    }
  });

  it("H3: single visitor behind BFF cannot hold 10 concurrent SSE connections", async () => {
    const fresh = await startBackend("h3-bff");
    const prev = process.env.API_BASE_URL;
    process.env.API_BASE_URL = fresh.baseUrl;

    const controllers: AbortController[] = [];
    const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
    const statuses: number[] = [];

    try {
      for (let i = 0; i < 10; i++) {
        const controller = new AbortController();
        controllers.push(controller);
        const res = await getMessagesStream(
          new NextRequest("http://localhost:3000/api/messages/stream", {
            headers: { "x-forwarded-for": "203.0.113.77" },
            signal: controller.signal,
          })
        );
        statuses.push(res.status);
        if (res.ok && res.body) {
          readers.push(res.body.getReader());
        }
      }
      const rejected = statuses.filter((s) => s === 429 || s === 503).length;
      assert.ok(
        rejected > 0,
        `expected at least one SSE connection from the same IP to be rejected (429/503), got ${JSON.stringify(statuses)}`
      );
    } finally {
      for (const c of controllers) {
        c.abort();
      }
      for (const r of readers) {
        await r.cancel().catch(() => {});
      }
      if (prev === undefined) {
        delete process.env.API_BASE_URL;
      } else {
        process.env.API_BASE_URL = prev;
      }
      await fresh.stop();
    }
  });

  it("L3: BFF production config fails fast when API_BASE_URL is unset", () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevApiBase = env.API_BASE_URL;
    const prevMusicBase = env.MUSIC_API_BASE_URL;

    try {
      env.NODE_ENV = "production";
      delete env.API_BASE_URL;
      delete env.MUSIC_API_BASE_URL;
      assert.throws(
        () => getBackendApiBaseUrl(),
        /API_BASE_URL/i,
        "expected getBackendApiBaseUrl() to throw in production when API_BASE_URL is unset"
      );
    } finally {
      if (prevNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prevNodeEnv;
      if (prevApiBase === undefined) delete env.API_BASE_URL;
      else env.API_BASE_URL = prevApiBase;
      if (prevMusicBase === undefined) delete env.MUSIC_API_BASE_URL;
      else env.MUSIC_API_BASE_URL = prevMusicBase;
    }
  });
});
