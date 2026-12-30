import type { Metadata } from "next";
import localFont from "next/font/local";
import { DevDebugTool } from "@/components/dev/dev-debug-tool";
import { MotionProvider } from "@/components/layout/motion-provider";
import "./globals.css";

const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  weight: "300 900",
  style: "normal",
  variable: "--font-figtree",
  display: "swap",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://rogerdy.dev";
const siteTitle = "Roger Dy - Software Dev";
const siteDescription =
  "Portfolio of Roger Dy - full-stack developer in Malolos, Bulacan. Real projects with their stack and architecture decisions.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: siteTitle,
  description: siteDescription,
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Roger Dy - Full-stack developer",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/site.webmanifest",
};

// Sets the theme before first paint to avoid a flash of the wrong scheme.
const themeInit = `(function(){try{var t=localStorage.getItem("theme");document.documentElement.dataset.colorScheme=(t==="light")?"light":"dark";}catch(e){document.documentElement.dataset.colorScheme="dark";}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-color-scheme="dark" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className={`${figtree.variable} antialiased`}>
        <MotionProvider>{children}</MotionProvider>
        <DevDebugTool />
      </body>
    </html>
  );
}
