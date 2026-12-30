import type { MetadataRoute } from "next";
import { projects } from "@/lib/data/projects";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://rogerdy.dev").replace(/\/$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const staticRoutes = ["/", "/about", "/projects", "/music"].map((route) => ({
    url: `${siteUrl}${route}`,
  }));

  const projectRoutes = projects.map((project) => ({
    url: `${siteUrl}/projects/${project.slug}`,
  }));

  return [...staticRoutes, ...projectRoutes];
}
