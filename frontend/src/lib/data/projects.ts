import type { IllustrationDiagramName } from "@/components/projects/diagrams";

export type SectionTableCell = string | { value: string; highlight?: boolean };

export type SectionTable = {
  caption?: string;
  columns: { label: string; align?: "left" | "right" }[];
  rows: SectionTableCell[][];
};

export type Section = {
  id: string;
  heading: string;
  level: 2 | 3;
  body?: string[];
  list?: string[];
  table?: SectionTable;
  illustration?: { diagram: IllustrationDiagramName; alt: string; caption: string };
};

export type ProjectRepo = {
  name: string;
  lang: string;
  color: string;
  href?: string;
};

export type Project = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  role: string;
  period: string;
  readTime: string;
  status: string;
  image: string;
  githubUrl?: string;
  liveUrl?: string;
  hasDiagram?: boolean;
  tags: string[];
  repos: ProjectRepo[];
  callout: string;
  sections: Section[];
};

export const projects: Project[] = [
  {
    slug: "ryzenhv-docker-reliability",
    name: "RyzenHV Docker Reliability",
    tagline: "Improving Docker Desktop reliability on AMD Ryzen through RyzenHV",
    description:
      "An open-source contribution addressing vCPU allocation, HyperKit code signing, stale PID recovery, and Docker Desktop configuration on AMD Ryzen macOS systems.",
    role: "Open-source Contributor",
    period: "2026",
    readTime: "7 min read",
    status: "Open · Unmerged",
    image: "/projects/ryzenhv-architecture.svg",
    githubUrl: "https://github.com/OverlordDev/ryzen-hypervisor.framework/pull/16",
    tags: ["C++", "C", "Shell", "macOS", "Hypervisor.framework", "AMD SVM", "Docker Desktop"],
    repos: [
      {
        name: "OverlordDev/ryzen-hypervisor.framework",
        lang: "C++ / C",
        color: "#00599C",
        href: "https://github.com/OverlordDev/ryzen-hypervisor.framework",
      },
    ],
    callout:
      "Submitted in open PR #16 and still unmerged. Results below are from my own testing on an AMD Ryzen 7 7700 running macOS Tahoe 26.5.2; they have not been independently reproduced by the maintainer.",
    sections: [
      {
        id: "what-it-is",
        heading: "What it is",
        level: 2,
        body: [
          "RyzenHV is an experimental macOS kernel extension that implements Apple's Hypervisor.framework API on AMD Ryzen processors using AMD Secure Virtual Machine (SVM). This lets virtualization software built around Apple's hypervisor interfaces run on AMD based Hackintosh systems.",
          "My contribution focused on making Docker Desktop's native HyperKit integration more reliable: preserving virtual CPU assignment, avoiding runtime edits to signed code, recovering from stale process files, and handling Docker's JSON settings safely.",
        ],
      },
      {
        id: "key-changes",
        heading: "Key changes",
        level: 2,
        body: [
          "The contribution addresses four failure modes across RyzenHV's kernel frontend, HyperKit patching pipeline, lifecycle cleanup, and Docker Desktop settings management.",
        ],
      },
      {
        id: "vcpu-allocation",
        heading: "vCPU slot allocation",
        level: 3,
        body: [
          "HyperKit starts virtual CPU threads concurrently and expects hv_vcpu_create to return the exact slot encoded in each thread's vcpu:<n> name. RyzenHV's kernel frontend originally chose the next free slot, so creation order could differ from the requested index and leave Docker stuck during startup.",
          "I changed the tVcpuCreate handler in kext/Source/HvFrontend.cpp to inspect a bounded part of the calling thread's user stack, copy the tested HyperKit build's vCPU hint with copyin, and validate that the requested slot is in range and unused. If no safe hint is found, it falls back to the existing allocator. The rhv_vcpuhint=0 boot argument disables hint handling.",
        ],
        illustration: {
          diagram: "vcpuSequence",
          alt: "Sequence diagram of HyperKit requesting a virtual CPU slot and RyzenHV validating and returning the matching slot",
          caption: "The vCPU hint lets the kernel frontend return the slot HyperKit requested, with validation and fallback allocation.",
        },
      },
      {
        id: "hyperkit-code-signing",
        heading: "HyperKit pre-execution patching",
        level: 3,
        body: [
          "The previous compatibility path modified HyperKit instructions in memory after launch. Under macOS code-signing enforcement, changing signed executable pages could terminate HyperKit with a Code Signature Invalid error, while the workaround relaxed AMFI globally.",
          "I added rhv-hkpatch to copy HyperKit, locate the required byte patterns in its Mach-O __TEXT segment, patch the AMD CPU vendor check and guest linear-address verification, then re-sign the copy. The wrapper runs that modified binary. Pattern matches must be unambiguous; unsupported layouts are rejected. A per-process code-signing relaxation path is included as a fallback when patterns are unavailable and still depends on macOS kernel internals.",
        ],
      },
      {
        id: "stale-pid-recovery",
        heading: "Stale PID recovery",
        level: 3,
        body: [
          "After a forceful HyperKit termination, hyperkit.pid could remain behind. If macOS later reused that process ID for another application, Docker could mistake the stale file for a running HyperKit instance and fail with “Failed to set up pidfile.”",
          "The integration scripts now check that the recorded process is actually HyperKit and remove stale files. I also changed the launchd maintenance service to run every five minutes, adding recovery beyond startup cleanup and helping Docker Resource Saver stop/start cycles.",
        ],
      },
      {
        id: "docker-json-settings",
        heading: "Docker JSON settings",
        level: 3,
        body: [
          "On macOS Tahoe, plutil -replace could fail with “Conversion to OpenStep format is not supported” for Docker's settings-store.json. I added a json_set_bool helper that updates JSON through JavaScript for Automation (osascript), with a Perl JSON::PP fallback and support for older property-list configuration states.",
          "This overlaps with a simpler fix in RyzenHV 0.7.9 beta. The maintainer can keep that change or choose the more comprehensive handling proposed in my PR.",
        ],
      },
      {
        id: "testing-results",
        heading: "Testing and results",
        level: 2,
        body: [
          "I tested on an AMD Ryzen 7 7700 (Zen 4), macOS Tahoe 26.5.2, Docker Desktop 4.97.0 Intel build, and HyperKit v0.20210107-12-gadc4ea, with up to 16 virtual CPUs. On this machine, Docker initialized all 16 vCPUs; repeated forceful Docker/HyperKit termination and Resource Saver stop/start cycles recovered without a machine restart or the stale PID failure.",
          "The 16-thread sysbench run reached about 2.04× the four-thread throughput, showing multi-vCPU execution in this environment rather than native CPU performance; scaling was not linear.",
        ],
        table: {
          caption:
            "Sysbench CPU throughput measured inside Docker Desktop 4.97.0 (HyperKit) on AMD Ryzen 7 7700, macOS Tahoe 26.5.2. Scaling relative to 4 threads is sub-linear and does not represent native CPU performance.",
          columns: [
            { label: "Threads", align: "left" },
            { label: "Events / sec", align: "right" },
            { label: "vs. 4 threads", align: "right" },
            { label: "Per thread", align: "right" },
          ],
          rows: [
            ["4 (baseline)", "25,131", "1.00×", "6,283"],
            ["12", "48,528", "1.93×", "4,044"],
            [
              "16",
              { value: "51,191", highlight: true },
              { value: "2.04×", highlight: true },
              "3,199",
            ],
          ],
        },
        list: [
          "Verified clean builds and test runs for make kext, make tools, make shim, and make test.",
          "Added tests/hkpatch_test.c covering synthetic thin and universal Mach-O files, already-patched binaries, ambiguous patterns, and unsupported formats.",
        ],
      },
      {
        id: "limitations",
        heading: "Limitations",
        level: 2,
        body: [
          "The vCPU stack inspection and patch patterns target the tested HyperKit build and may need updates if its internals change. The patcher refuses ambiguous or unsupported matches rather than guessing.",
          "This contribution targets Docker Desktop 4.97.0's Intel build and HyperKit, which Docker treats as a legacy virtualization option. A future move to Apple's Virtualization framework is a separate architectural effort. I did not retest Parallels, Kubernetes, Docker extensions, sleep/wake, or macOS Sequoia compatibility; Parallels also retains a separate AMFI requirement.",
        ],
      },
      {
        id: "contribution-status",
        heading: "Contribution status",
        level: 2,
        body: [
          "Pull Request #16 is open and unmerged. These changes are submitted for upstream consideration and should not be presented as an accepted or shipped RyzenHV feature.",
        ],
      },
      {
        id: "environment-and-stack",
        heading: "Environment and stack",
        level: 2,
        list: [
          "Platform: AMD Ryzen 7 7700, macOS Tahoe 26.5.2, Docker Desktop 4.97.0 Intel build, HyperKit v0.20210107-12-gadc4ea",
          "Languages and system APIs: C++, C, Shell, macOS kernel extensions, Hypervisor.framework, AMD SVM, Mach-O",
          "Integration: Docker Desktop, launchd, osascript, Perl JSON::PP",
        ],
      },
    ],
  },
  {
    slug: "knocksense",
    name: "KnockSense",
    tagline: "Real-time faculty monitoring and RFID smart door lock system",
    description:
      "A real-time faculty monitoring and attendance system with an ESP32-based RFID door lock, paired with a React web portal served from LittleFS and a Flutter mobile app.",
    role: "Project Lead and Lead Developer",
    period: "Feb 2025 - Oct 2025",
    readTime: "5 min read",
    status: "Thesis Defended!",
    image: "/projects/knocksense.webp",
    hasDiagram: true,
    tags: ["Flutter", "Firebase", "Arduino", "Dart", "C++", "React", "TailwindCSS"],
    repos: [
      {
        name: "Astral420/KnockSense",
        lang: "C++ / Dart",
        color: "#00878F",
        href: "https://github.com/Astral420/KnockSense",
      },
    ],
    callout:
      "Built as my B.S. IT thesis project at STI College Malolos (Feb 2025 - Oct 2025), uniting custom ESP32 RFID hardware, real-time Firebase sync, and mobile/web interfaces into one working campus system.",
    sections: [
      {
        id: "what-it-is",
        heading: "What it is",
        level: 2,
        body: [
          "KnockSense is an IoT faculty monitoring, attendance, and scheduling platform built around an ESP32-based RFID door lock. Faculty tap in to unlock doors and record attendance, while staff and students can track live availability and schedules.",
          "The system spans hardware firmware, cloud real-time sync, an embedded web interface hosted directly on the microcontroller via LittleFS, and a cross-platform Flutter mobile client.",
        ],
      },
      {
        id: "role-and-scope",
        heading: "Role and scope",
        level: 2,
        body: [
          "As Project Lead and Lead Developer, I owned the end-to-end architecture connecting the physical lock hardware with the mobile and web software, coordinating hardware/electronics integration alongside the backend data model and client apps.",
        ],
      },
      {
        id: "architecture-decisions",
        heading: "Architecture decisions",
        level: 2,
        body: [
          "Because physical door hardware needs low-latency state updates and resilient local access, every layer was chosen to keep hardware, cloud, and clients cleanly correlated.",
        ],
      },
      {
        id: "esp32-and-firebase",
        heading: "ESP32 + Firebase Realtime Database",
        level: 3,
        body: [
          "The RFID lock runs on an ESP32 using the Arduino framework, syncing door state, RFID events, and attendance logs through Firebase Realtime Database. That gave instant bidirectional correlation between hardware taps and connected mobile/web clients without maintaining a separate custom broker.",
        ],
      },
      {
        id: "littlefs-web-and-flutter",
        heading: "Embedded React web UI + Flutter mobile app",
        level: 3,
        body: [
          "Administrative controls run as a React and TailwindCSS web interface stored directly inside LittleFS on the ESP32 for direct device access, while the day-to-day mobile experience runs in Flutter (Dart) for monitoring and scheduling.",
        ],
      },
      {
        id: "scheduled-jobs",
        heading: "Automated scheduling via Cloud Scheduler",
        level: 3,
        body: [
          "Time-based attendance and status transitions are handled with Google Cloud Scheduler cron jobs so schedule resets and periodic checks stay decoupled from the microcontroller's main loop.",
        ],
      },
      {
        id: "stack-summary",
        heading: "Core stack",
        level: 2,
        list: [
          "Hardware & Firmware: ESP32, Arduino framework, C++, RFID, LittleFS",
          "Clients: Flutter (Dart) mobile app, React + TailwindCSS embedded web UI",
          "Cloud & Automation: Firebase Realtime Database, Google Cloud Scheduler",
        ],
      },
    ],
  },
  {
    slug: "cardflow",
    name: "CardFlow",
    tagline: "Automated cropping, rotation, and deduplication for trading card scans",
    description:
      "Crops, deduplicates, and auto-rotates raw trading card scans asynchronously to streamline batch card entry into Card Dealer Pro.",
    role: "Solo Full Stack Developer",
    period: "2026",
    readTime: "5 min read",
    status: "Live",
    image: "/projects/cardflow.webp",
    liveUrl: "https://cardflowtool.tech",
    hasDiagram: true,
    tags: ["React", "TypeScript", "Python", "FastAPI", "OpenCV", "PostgreSQL", "Celery", "Redis"],
    repos: [
      {
        name: "Astral420/CardFlow",
        lang: "Python / TypeScript",
        color: "#3776AB",
        href: "https://github.com/Astral420/CardFlow",
      },
    ],
    callout:
      "CardFlow is live at cardflowtool.tech and automates the repetitive prep step before importing raw card scans into Card Dealer Pro.",
    sections: [
      {
        id: "what-it-is",
        heading: "What it is",
        level: 2,
        body: [
          "CardFlow is a web tool built to process raw trading card scan batches. Instead of manually cropping, straightening, and hunting down duplicates across large folders of images, users upload a batch and review cleaned, deduplicated outputs ready for Card Dealer Pro.",
        ],
      },
      {
        id: "why-it-exists",
        heading: "Why it exists",
        level: 2,
        body: [
          "Preparing raw trading card scans by hand is slow and error-prone. Splitting ingestion from computer-vision processing keeps the review interface responsive even when large batches run through cropping and duplicate detection.",
        ],
      },
      {
        id: "architecture-decisions",
        heading: "Architecture decisions",
        level: 2,
        body: [
          "The architecture separates fast request handling, heavy image processing, structured metadata, and binary asset storage.",
        ],
      },
      {
        id: "fastapi-and-celery",
        heading: "FastAPI ingest with Celery + Redis workers",
        level: 3,
        body: [
          "FastAPI handles authentication, batch ingestion, card review endpoints, and queue status. Heavy computer-vision steps—extraction, OpenCV cropping, auto-rotation, perceptual hashing, and duplicate detection—run asynchronously inside Celery workers backed by Redis.",
        ],
      },
      {
        id: "postgres-and-r2",
        heading: "PostgreSQL metadata + Cloudflare R2 storage",
        level: 3,
        body: [
          "PostgreSQL (via SQLAlchemy) stores batches, scans, crops, users, and review state. Both raw and cropped images live in Cloudflare R2 so the API and database stay light while media remains cheap to store and serve.",
        ],
      },
      {
        id: "deployment",
        heading: "Deployment pipeline",
        level: 3,
        body: [
          "The React + TypeScript frontend deploys on Vercel, while containerized backend services and workers run on Oracle Cloud using Docker and GitHub Actions.",
        ],
      },
      {
        id: "stack-summary",
        heading: "Core stack",
        level: 2,
        list: [
          "Frontend: React, TypeScript (Vercel)",
          "API & Workers: Python, FastAPI, Celery, OpenCV, Redis, SQLAlchemy",
          "Data & Infra: PostgreSQL, Cloudflare R2, Docker, Oracle Cloud, GitHub Actions",
        ],
      },
    ],
  },
  {
    slug: "jobswipe",
    name: "JobSwipe",
    tagline: "Mobile-first swipe-based job matching and real-time messaging",
    description:
      "A mobile-first job matching platform combining swipe-based candidate screening, job posting, matching, and in-app messaging with company onboarding.",
    role: "Project Manager and Backend Lead",
    period: "2026",
    readTime: "4 min read",
    status: "Internship Project",
    image: "/projects/jobswipe.webp",
    hasDiagram: true,
    tags: ["React Native", "TypeScript", "Laravel", "PostgreSQL", "MongoDB", "Redis", "Docker"],
    repos: [
      {
        name: "mamasalanang-gerald/JobSwipe",
        lang: "TypeScript / PHP",
        color: "#3178C6",
        href: "https://github.com/mamasalanang-gerald/JobSwipe",
      },
    ],
    callout:
      "As Project Manager and Backend Lead, I led the Laravel API, hybrid database design, queue/broadcasting infrastructure, and team delivery.",
    sections: [
      {
        id: "what-it-is",
        heading: "What it is",
        level: 2,
        body: [
          "JobSwipe pairs a mobile-first React Native (Expo) experience with a Laravel backend to simplify hiring. Candidates and employers onboard quickly, browse and swipe through opportunities or applicants, match, and move directly into in-app messaging.",
        ],
      },
      {
        id: "architecture-decisions",
        heading: "Architecture decisions",
        level: 2,
        body: [
          "The backend combines relational integrity for matching workflows with flexible document storage for evolving profile and listing content, tied together by Redis-powered queues and WebSockets.",
        ],
      },
      {
        id: "polyglot-persistence",
        heading: "PostgreSQL + MongoDB hybrid storage",
        level: 3,
        body: [
          "Core transactional records—users, jobs, matches, and onboarding state—live in PostgreSQL. Flexible profile and content payloads live in MongoDB, keeping strict schemas where relationships matter without forcing constant migrations on rich profile fields.",
        ],
      },
      {
        id: "realtime-and-queues",
        heading: "Laravel Horizon + Reverb over Redis",
        level: 3,
        body: [
          "Redis powers caching, background queues monitored with Laravel Horizon, and real-time event fan-out via Laravel Reverb WebSockets for live in-app messaging and match updates.",
        ],
      },
      {
        id: "infra-and-media",
        heading: "Containerized hosting and object storage",
        level: 3,
        body: [
          "Services are Dockerized and hosted on AWS EC2, with uploaded media stored in Cloudflare R2 to decouple file storage from the application server.",
        ],
      },
      {
        id: "stack-summary",
        heading: "Core stack",
        level: 2,
        list: [
          "Mobile: React Native (Expo), TypeScript",
          "Backend: PHP, Laravel, Laravel Horizon, Laravel Reverb (WebSockets)",
          "Data & Infra: PostgreSQL, MongoDB, Redis, Docker, AWS EC2, Cloudflare R2",
        ],
      },
    ],
  },
  {
    slug: "servify",
    name: "Servify",
    tagline: "Service marketplace for booking, reviews, and provider management",
    description:
      "A service marketplace platform connecting clients with providers for booking, reviews, and service management.",
    role: "Backend Lead, focused in API design",
    period: "2026",
    readTime: "3 min read",
    status: "7-day internship MVP",
    image: "/projects/servify.png",
    hasDiagram: false,
    tags: ["React", "Express.js", "JavaScript", "PostgreSQL", "Docker", "TailwindCSS"],
    repos: [],
    callout:
      "Focused on straightforward, well-structured REST API design with Express.js, JWT auth, PostgreSQL, and Dockerized local/deployment environments.",
    sections: [
      {
        id: "what-it-is",
        heading: "What it is",
        level: 2,
        body: [
          "Servify connects clients looking for services with providers managing listings, bookings, and customer reviews through a clean React and TailwindCSS web interface.",
        ],
      },
      {
        id: "role-and-scope",
        heading: "Role and API design focus",
        level: 2,
        body: [
          "As Backend Lead, I focused on designing the Express.js REST API, structuring the PostgreSQL schema for bookings and reviews, implementing JWT-based authentication, and containerizing the services with Docker for consistent development and deployment.",
        ],
      },
      {
        id: "architecture-decisions",
        heading: "Architecture notes",
        level: 2,
        body: [
          "Servify intentionally follows a classic three-tier setup—React/Vite frontend, Express.js API, and PostgreSQL—without unnecessary distributed complexity or queues. Keeping the architecture compact made iteration fast and API contracts easy for the team to consume.",
        ],
      },
      {
        id: "stack-summary",
        heading: "Core stack",
        level: 2,
        list: [
          "Frontend: React, Vite, TailwindCSS, JavaScript",
          "Backend: Express.js, JWT authentication",
          "Data & Infra: PostgreSQL, Docker",
        ],
      },
    ],
  },
];

export const MAX_FEATURED_PROJECTS = 4;

/**
 * Developer-controlled order of featured projects for the home collage.
 * Only up to MAX_FEATURED_PROJECTS (4) are shown; slugs that don't match
 * a project in `projects` are ignored.
 */
export const FEATURED_PROJECT_SLUGS: string[] = [
  "ryzenhv-docker-reliability",
  "knocksense",
  "cardflow",
  "jobswipe",
  "servify",
];

export function getFeaturedProjects(): Project[] {
  const ordered = FEATURED_PROJECT_SLUGS.map((slug) => getProject(slug)).filter(
    (p): p is Project => Boolean(p)
  );
  const source = ordered.length > 0 ? ordered : projects;
  return source.slice(0, MAX_FEATURED_PROJECTS);
}

export function getProject(slug: string): Project | undefined {
  return projects.find((p) => p.slug === slug);
}

/** Flatten the TOC: h2 sections + their h3 children */
export function tocFor(project: Project) {
  return project.sections
    .filter((s) => s.level === 2 || s.level === 3)
    .map((s) => ({ id: s.id, heading: s.heading, level: s.level }));
}
