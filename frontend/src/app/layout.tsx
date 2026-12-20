import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { DevDebugTool } from "@/components/dev-debug-tool";
import "./globals.css";

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Roger Dy - Software Dev",
  description:
    "Portfolio of Roger Dy - full-stack developer in Malolos, Bulacan. Real projects with their stack and architecture decisions.",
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
        {children}
        <DevDebugTool />
      </body>
    </html>
  );
}
