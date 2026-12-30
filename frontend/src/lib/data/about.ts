export type AboutLink = {
  id: "github" | "linkedin" | "cv" | "email" | "projects";
  label: string;
  href: string;
  external: boolean;
};

export type AboutStat = {
  value: string;
  label: string;
  detail?: string;
  href: string;
  live?: boolean;
};

export type ExperienceItem = {
  year: string;
  role: string;
  org: string;
  description?: string;
};

export type HackathonItem = {
  year: string;
  title: string;
  org: string;
  award?: string;
  href?: string;
  description?: string;
};

export type HardwareSpec = {
  label: string;
  value: string;
};

export type SetupItem = {
  label: string;
  iconKey: TechIconKey;
  brandColor?: string;
  specsTitle?: string;
  specs?: HardwareSpec[];
};

export type StackItem = {
  label: string;
  category: "Languages" | "Frontend" | "Backend & Data" | "Infra & Tools" | "Hardware";
  iconKey: TechIconKey;
  brandColor?: string;
  featured?: boolean;
  specsTitle?: string;
  specs?: HardwareSpec[];
};

export type TechIconKey =
  | "typescript"
  | "javascript"
  | "dart"
  | "python"
  | "php"
  | "cplusplus"
  | "go"
  | "sql"
  | "html5"
  | "css"
  | "nextjs"
  | "react"
  | "reactnative"
  | "flutter"
  | "expo"
  | "tailwindcss"
  | "figma"
  | "nodejs"
  | "express"
  | "laravel"
  | "fastapi"
  | "celery"
  | "sqlalchemy"
  | "opencv"
  | "postgresql"
  | "mysql"
  | "mongodb"
  | "firebase"
  | "redis"
  | "websocket"
  | "arduino"
  | "docker"
  | "aws"
  | "cloudflare"
  | "oracle"
  | "gcp"
  | "macos"
  | "cachyos"
  | "hyprland"
  | "linux"
  | "git"
  | "github"
  | "githubactions"
  | "ghostty"
  | "obsidian"
  | "raycast"
  | "vercel"
  | "claudecode"
  | "codex"
  | "opencode"
  | "laptop"
  | "keyboard"
  | "desktop"
  | "pc-case"
  | "samsung"
  | "mic";

export const ABOUT_PROFILE = {
  eyebrow: "Full-Stack Developer · Bulacan, PH",
  name: "Roger Dy",
  firstName: "Roger",
  bio: "A backend-leaning full-stack developer focused on building scalable web, mobile, and software applications. I do believe learning new things is always a good thing, but I also make sure I find ways to enjoy the process for it to be worth it.",
  photoSrc: "/me.jpg",
  photoAlt: "Portrait photo of Roger Dy",
  copyright: "© 2026 Roger Dy",
};

export const ABOUT_LINKS: AboutLink[] = [
  { id: "github", label: "github", href: "https://github.com/Astral420", external: true },
  { id: "linkedin", label: "linkedin", href: "https://www.linkedin.com/in/roger-dy", external: true },
  { id: "cv", label: "cv", href: "/cv.pdf", external: true },
  { id: "email", label: "email", href: "mailto:dyrogerfredrick@gmail.com", external: false },
  { id: "projects", label: "case studies", href: "/projects", external: false },
];

export const ABOUT_STATS: AboutStat[] = [
  {
    value: "4",
    label: "Case Studies",
    detail: "Projects with architecture notes",
    href: "/projects",
  },
  {
    value: "—",
    label: "Contributions",
    detail: "Commits over the past year",
    href: "/#chart",
  },
  {
    value: "5+",
    label: "Tech Stack",
    detail: "Languages & Frameworks",
    href: "#about-stack",
  },
];

export const EXPERIENCE: ExperienceItem[] = [

  {
    year: "2026",
    role: "Freelance Full Stack Developer",
    org: "Self-Employed",

  },
  {
    year: "2026",
    role: "Full Stack Developer Intern",
    org: "SOCIA",
    description: "Worked with internship training projects focusing on backend development.",
  },
  {
    year: "2026",
    role: "BS Information Technology",
    org: "STI College Malolos",

  },

];

export const HACKATHONS: HackathonItem[] = [
  {
    year: "2026",
    title: "Socia Intern Hackathon",
    org: "SOCIA",
  },
];

/* Placeholder Gaming PC specs — replace with real dual-boot build details. */
export const GAMING_PC_SPECS: HardwareSpec[] = [
  { label: "OS", value: "Windows 11 / CachyOS (Hyprland) / macOS 26 Tahoe" },
  { label: "CPU", value: "Ryzen 7 7700" },
  { label: "GPU", value: "RX 6600" },
  { label: "RAM", value: "32 GB DDR5 6000Mhz" },
  { label: "Storage", value: "Kingston 1 TB NVME SSD" },
];

export const STUFF_TECHSTACK: SetupItem[] = [
  { iconKey: "typescript", label: "TypeScript" },
  { iconKey: "nextjs", label: "Next.js" },
  { iconKey: "laravel", label: "Laravel" },
  { iconKey: "fastapi", label: "FastAPI" },
  { iconKey: "postgresql", label: "PostgreSQL" },
];

export const HARDWARE_ITEMS: SetupItem[] = [
  { label: "2019 MacBook Pro", iconKey: "laptop", brandColor: "#8B949E" },
  { label: "Corsair K70", iconKey: "keyboard", brandColor: "#8B949E" },
  {
    label: "Gaming PC",
    iconKey: "pc-case",
    brandColor: "#8B949E",
    specsTitle: "Gaming PC · Triple Boot",
    specs: GAMING_PC_SPECS,
  },
  { label: "Samsung S10+", iconKey: "samsung", brandColor: "#8B949E" },
  { label: "Maono DM20", iconKey: "mic", brandColor: "#8B949E" },
];

export const SOFTWARE_ITEMS: SetupItem[] = [
  { label: "macOS 26 Tahoe", iconKey: "macos", brandColor: "#8B949E" },
  { label: "Ghostty", iconKey: "ghostty", brandColor: "#4B9CD3" },
  { label: "Docker", iconKey: "docker", brandColor: "#2496ED" },

];

/* Full tech stack sourced from portfolio-v1 plus current setup. */
export const TECH_STACK: StackItem[] = [
  // Languages
  { label: "TypeScript", category: "Languages", iconKey: "typescript", brandColor: "#3178C6", featured: true },
  { label: "JavaScript", category: "Languages", iconKey: "javascript", brandColor: "#D4A71C" },
  { label: "Python", category: "Languages", iconKey: "python", brandColor: "#3776AB" },
  { label: "PHP", category: "Languages", iconKey: "php", brandColor: "#777BB4" },
  { label: "Dart", category: "Languages", iconKey: "dart", brandColor: "#0175C2" },
  { label: "C++", category: "Languages", iconKey: "cplusplus", brandColor: "#00599C" },
  { label: "Go", category: "Languages", iconKey: "go", brandColor: "#00ADD8" },
  { label: "SQL", category: "Languages", iconKey: "sql", brandColor: "#4B9CD3" },

  // Frontend & Mobile
  { label: "HTML", category: "Frontend", iconKey: "html5", brandColor: "#E34F26" },
  { label: "CSS", category: "Frontend", iconKey: "css", brandColor: "#663399" },
  { label: "Next.js", category: "Frontend", iconKey: "nextjs", brandColor: "#F5F5F5", featured: true },
  { label: "React", category: "Frontend", iconKey: "react", brandColor: "#1BA1CC", featured: true },
  { label: "React Native", category: "Frontend", iconKey: "reactnative", brandColor: "#1BA1CC" },
  { label: "Flutter", category: "Frontend", iconKey: "flutter", brandColor: "#02569B" },
  { label: "Expo", category: "Frontend", iconKey: "expo", brandColor: "#8B949E" },
  { label: "Tailwind CSS", category: "Frontend", iconKey: "tailwindcss", brandColor: "#06B6D4" },
  { label: "Figma", category: "Frontend", iconKey: "figma", brandColor: "#F24E1E" },

  // Backend & Data
  { label: "Node.js", category: "Backend & Data", iconKey: "nodejs", brandColor: "#4F9B43" },
  { label: "Express.js", category: "Backend & Data", iconKey: "express", brandColor: "#8B949E" },
  { label: "Laravel", category: "Backend & Data", iconKey: "laravel", brandColor: "#FF2D20", featured: true },
  { label: "FastAPI", category: "Backend & Data", iconKey: "fastapi", brandColor: "#009688", featured: true },
  { label: "PostgreSQL", category: "Backend & Data", iconKey: "postgresql", brandColor: "#4A86C8", featured: true },
  { label: "MySQL", category: "Backend & Data", iconKey: "mysql", brandColor: "#4479A1" },
  { label: "MongoDB", category: "Backend & Data", iconKey: "mongodb", brandColor: "#47A248" },
  { label: "Firebase", category: "Backend & Data", iconKey: "firebase", brandColor: "#DD2C00" },
  { label: "Redis", category: "Backend & Data", iconKey: "redis", brandColor: "#FF4438" },
  { label: "Celery", category: "Backend & Data", iconKey: "celery", brandColor: "#37814A" },
  { label: "OpenCV", category: "Backend & Data", iconKey: "opencv", brandColor: "#5C3EE8" },
  { label: "SQLAlchemy", category: "Backend & Data", iconKey: "sqlalchemy", brandColor: "#D71F00" },
  { label: "WebSockets", category: "Backend & Data", iconKey: "websocket", brandColor: "#4B9CD3" },

  // Infra & Tools
  { label: "macOS 26 Tahoe", category: "Infra & Tools", iconKey: "macos", brandColor: "#8B949E", featured: true },
  { label: "CachyOS", category: "Infra & Tools", iconKey: "cachyos", brandColor: "#00AA88", featured: true },
  { label: "Hyprland", category: "Infra & Tools", iconKey: "hyprland", brandColor: "#58E1FF" },
  { label: "Linux", category: "Infra & Tools", iconKey: "linux", brandColor: "#D69E0E" },
  { label: "Docker", category: "Infra & Tools", iconKey: "docker", brandColor: "#2496ED", featured: true },
  { label: "Git", category: "Infra & Tools", iconKey: "git", brandColor: "#F05032" },
  { label: "GitHub", category: "Infra & Tools", iconKey: "github", brandColor: "#8B949E" },
  { label: "GitHub Actions", category: "Infra & Tools", iconKey: "githubactions", brandColor: "#2088FF" },
  { label: "AWS", category: "Infra & Tools", iconKey: "aws", brandColor: "#FF9900" },
  { label: "Cloudflare", category: "Infra & Tools", iconKey: "cloudflare", brandColor: "#F38020" },
  { label: "Oracle Cloud", category: "Infra & Tools", iconKey: "oracle", brandColor: "#F80000" },
  { label: "Google Cloud", category: "Infra & Tools", iconKey: "gcp", brandColor: "#4285F4" },
  { label: "Arduino", category: "Infra & Tools", iconKey: "arduino", brandColor: "#00878F" },
  { label: "Ghostty", category: "Infra & Tools", iconKey: "ghostty", brandColor: "#4F6DF5" },
  { label: "Claude Code", category: "Infra & Tools", iconKey: "claudecode", brandColor: "#D97757" },
  { label: "Codex", category: "Infra & Tools", iconKey: "codex", brandColor: "#8B949E" },
  { label: "OpenCode", category: "Infra & Tools", iconKey: "opencode", brandColor: "#8B949E" },


  // Hardware
  ...HARDWARE_ITEMS.map((item) => ({
    label: item.label,
    category: "Hardware" as const,
    iconKey: item.iconKey,
    brandColor: item.brandColor,
    specsTitle: item.specsTitle,
    specs: item.specs,
  })),
];
