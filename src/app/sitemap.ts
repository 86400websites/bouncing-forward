import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { publishedPosts } from "@/lib/blog";

// Use the same publication clock and refresh interval as the blog index.
export const revalidate = 3600;

const routes = [
  "",
  "/book",
  "/course",
  "/compass-and-path",
  "/stories",
  "/about",
  "/assess",
  "/enterprise",
  "/contact",
  "/faq",
  "/all-in",
  "/blog",
  "/webinar",
  "/premium",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const posts = publishedPosts().map((post) => `/blog/${post.slug}`);
  return [...routes, ...posts].map((path) => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
  }));
}
