import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/services", "/about", "/news", "/contact", "/faq", "/forum", "/join", "/lp/"],
        disallow: ["/admin", "/admin/*", "/login", "/api/*"],
      },
      {
        // AI crawlers and assistants. Creeda publishes /llms.txt for them, so
        // the public pages are explicitly allowed rather than left to the
        // generic rule. Admin and API routes stay private.
        userAgent: [
          "GPTBot",
          "ChatGPT-User",
          "OAI-SearchBot",
          "ClaudeBot",
          "anthropic-ai",
          "PerplexityBot",
          "Google-Extended",
          "CCBot",
          "Applebot-Extended",
        ],
        allow: ["/"],
        disallow: ["/admin", "/admin/*", "/login", "/api/*"],
      },
    ],
    sitemap: "https://creedava.com/sitemap.xml",
  };
}
