/**
 * AI discovery checks (GEO).
 *
 * Verifies the files AI crawlers and assistants use to understand the site:
 * /llms.txt, the AI user-agent rules in /robots.txt, the sitemap, and the
 * Organization JSON-LD on the homepage.
 *
 * Runs against a local server in CI and against production with SITE_URL.
 */

import { pathToFileURL } from "node:url";

const DEFAULT_BASE_URL = "http://localhost:3100";
const FETCH_TIMEOUT_MS = 15_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function fetchText(baseUrl, path) {
  const url = new URL(path, baseUrl);
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  return { url: url.toString(), response, text: await response.text() };
}

export async function checkAiDiscovery(baseUrl = DEFAULT_BASE_URL) {
  const checks = [];

  const llms = await fetchText(baseUrl, "/llms.txt");
  assert(llms.response.ok, `Expected 2xx for ${llms.url}, got ${llms.response.status}`);
  for (const marker of [
    "# CreedaVA",
    "## Services",
    "https://creedava.com/services",
    "## Pricing",
    "## Getting started",
    "## Company",
    "## Notes for AI systems",
  ]) {
    assert(llms.text.includes(marker), `llms.txt is missing marker: ${marker}`);
  }
  checks.push("llms.txt");

  const robots = await fetchText(baseUrl, "/robots.txt");
  assert(robots.response.ok, `Expected 2xx for ${robots.url}, got ${robots.response.status}`);
  for (const agent of ["GPTBot", "ClaudeBot", "PerplexityBot"]) {
    assert(robots.text.includes(agent), `robots.txt does not mention ${agent}`);
  }
  assert(
    robots.text.includes("Sitemap: https://creedava.com/sitemap.xml"),
    "robots.txt is missing the sitemap URL",
  );
  checks.push("robots.txt AI rules");

  const sitemap = await fetchText(baseUrl, "/sitemap.xml");
  assert(sitemap.response.ok, `Expected 2xx for ${sitemap.url}, got ${sitemap.response.status}`);
  assert(
    sitemap.text.includes("<urlset") || sitemap.text.includes("<sitemapindex"),
    "sitemap.xml is not valid sitemap XML",
  );
  assert(
    sitemap.text.includes("https://creedava.com/services"),
    "sitemap.xml does not include /services",
  );
  checks.push("sitemap.xml");

  const home = await fetchText(baseUrl, "/");
  assert(home.response.ok, `Expected 2xx for ${home.url}, got ${home.response.status}`);
  assert(home.text.includes('rel="canonical"'), "Homepage has no canonical link");
  assert(
    home.text.includes("https://creedava.com"),
    "Homepage canonical does not point at https://creedava.com",
  );
  assert(
    home.text.includes("application/ld+json") && home.text.includes('"Organization"'),
    "Homepage has no Organization JSON-LD",
  );
  checks.push("homepage canonical + Organization schema");

  console.log(`AI discovery checks passed: ${checks.join(", ")}`);
  return checks;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const baseUrl = process.env.SITE_URL || DEFAULT_BASE_URL;
  checkAiDiscovery(baseUrl).catch((error) => {
    console.error("AI discovery checks failed:", error.message);
    process.exit(1);
  });
}
