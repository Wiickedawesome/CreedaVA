/**
 * Centralized JSON-LD structured data generators.
 *
 * Each function returns a plain JSON-LD object.  Render in a page via:
 *
 *   <script type="application/ld+json"
 *     dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
 *   />
 */

import { BUSINESS_PHONE_E164 } from "@/lib/constants/contact";
import { DEFAULT_SENDER_ADDRESS } from "@/lib/constants/business-emails";

const SITE = "https://creedava.com";

/**
 * Serialize JSON-LD for embedding inside a <script> element.
 *
 * Raw JSON.stringify can emit `</script>` from user-controlled strings (a
 * forum title or post body, for example), closing the script element early and
 * turning the rest of the payload into injected HTML. Escaping `<`, `>` and `&`
 * keeps the payload inert while remaining valid JSON; the line-separator
 * escapes protect older JavaScript parsers.
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Stable entity id for the company.
 *
 * Every other node points at this instead of embedding its own copy, so the
 * Organization is declared once per page and referenced from
 * `WebPage.publisher`, `Service.provider`, `BlogPosting.author` and
 * `WebSite.publisher`. Before this the same full node was emitted up to three
 * times per page with nothing tying the copies together, so entity resolution
 * had to guess they were one company.
 */
export const ORGANIZATION_ID = `${SITE}/#organization`;

/**
 * Full business name. Search engines identify the company by this, so the brand
 * mark and the short name are declared alongside it as `alternateName`.
 */
const ORG_NAME = "Creeda Virtual Assistants";
const ORG_ALTERNATE_NAMES = ["CreedaVA", "Creeda"];

/**
 * The address published as the contact mailbox.
 *
 * Must be a real Workspace group. This deliberately reuses the default sender
 * rather than a literal: the two are the same mailbox, and the previous literal
 * (`info@creedava.com`) was not a group at all — it would have published a
 * contact address that cannot receive mail.
 */
const CONTACT_MAILBOX = DEFAULT_SENDER_ADDRESS;

/**
 * Absolute URL of the brand mark.
 *
 * `/apple-icon` is a file-based metadata route under `app/` that serves a
 * 180×180 PNG (measured 2026-11-29: HTTP 200, `image/png`, 3231 bytes). It
 * replaced `/icon.svg`, which was valid but vector — Google's logo guidance asks
 * for a raster of at least 112×112. The URL deliberately carries no extension;
 * `/apple-icon.png` is a 404.
 */
const LOGO = `${SITE}/apple-icon`;

// ─── Shared fragments ────────────────────────────────

/**
 * The one canonical Organization node.
 *
 * Emitted by the marketing layout on every public page — nothing else should
 * publish a copy of it.
 */
export const ORGANIZATION = {
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  name: ORG_NAME,
  alternateName: ORG_ALTERNATE_NAMES,
  url: SITE,
  logo: LOGO,
  description:
    "Professional virtual assistant services for businesses. Save time, reduce costs, and scale your operations.",
  address: { "@type": "PostalAddress", addressCountry: "BZ" },
  sameAs: ["https://linkedin.com/company/creedava"],
  contactPoint: {
    "@type": "ContactPoint",
    telephone: BUSINESS_PHONE_E164,
    url: `${SITE}/contact`,
    contactType: "customer service",
    availableLanguage: ["English", "Spanish"],
  },
};

/**
 * A pointer to ORGANIZATION, not a second copy.
 *
 * JSON-LD consumers merge nodes that share an `@id`, so this carries the
 * relationship without repeating the payload.
 */
const ORGANIZATION_REF = { "@id": ORGANIZATION_ID } as const;

// ─── WebSite (homepage) ──────────────────────────────

/**
 * No `potentialAction`.
 *
 * This used to advertise a sitelinks searchbox pointing at
 * `/forum?q={search_term_string}`. Nothing reads a `q` parameter anywhere in the
 * forum (measured 2026-11-29: no `searchParams` / `useSearchParams` /
 * `URLSearchParams` consumer, and `/forum?q=test` returns the unfiltered list),
 * and Google retired the sitelinks searchbox rich result in November 2024. A
 * claim the site cannot honour is worse than no claim.
 */
export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: ORG_NAME,
    url: SITE,
    publisher: ORGANIZATION_REF,
  };
}

// ─── BreadcrumbList ──────────────────────────────────

export interface BreadcrumbItem {
  name: string;
  href: string;
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.href.startsWith("http") ? item.href : `${SITE}${item.href}`,
    })),
  };
}

// ─── Service (services page) ─────────────────────────

export function serviceJsonLd(opts: {
  name: string;
  description: string;
  url?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: opts.name,
    description: opts.description,
    url: opts.url ?? `${SITE}/services`,
    provider: ORGANIZATION_REF,
    areaServed: { "@type": "Country", name: "United States" },
    availableLanguage: ["English", "Spanish"],
  };
}

// ─── FAQPage ─────────────────────────────────────────

export function faqJsonLd(
  questions: { question: string; answer: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions.map((q) => ({
      "@type": "Question",
      name: q.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: q.answer,
      },
    })),
  };
}

// ─── BlogPosting ─────────────────────────────────────

export function blogPostingJsonLd(opts: {
  title: string;
  slug: string;
  excerpt: string;
  publishedAt?: string;
  updatedAt?: string;
  featuredImage?: string;
  tags?: string[];
  citations?: { label: string; url?: string }[];
}) {
  // Schema.org `citation` is how a search engine learns the article is backed by
  // named sources rather than assertions. Only emit it when sources exist —
  // an empty array is a claim of its own.
  const citations = (opts.citations ?? []).filter((reference) => reference.label);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: opts.title,
    description: opts.excerpt,
    url: `${SITE}/news/${opts.slug}`,
    image: opts.featuredImage || LOGO,
    datePublished: opts.publishedAt,
    dateModified: opts.updatedAt ?? opts.publishedAt,
    author: ORGANIZATION_REF,
    publisher: ORGANIZATION_REF,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": `${SITE}/news/${opts.slug}`,
    },
    keywords: opts.tags?.join(", "),
    ...(citations.length > 0 ? { citation: citations } : {}),
  };
}

// ─── WebPage (landing pages, generic pages) ──────────

export function webPageJsonLd(opts: {
  name: string;
  description: string;
  url: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: opts.name,
    description: opts.description,
    url: opts.url.startsWith("http") ? opts.url : `${SITE}${opts.url}`,
    publisher: ORGANIZATION_REF,
  };
}

// ─── DiscussionForumPosting (forum threads) ──────────

export function forumPostingJsonLd(opts: {
  id: string;
  title: string;
  author: string;
  /** Omitted when the document has no creation timestamp — a guessed date is worse than none. */
  datePublished?: string;
  text: string;
  replyCount: number;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "DiscussionForumPosting",
    headline: opts.title,
    url: `${SITE}/forum/${opts.id}`,
    author: { "@type": "Person", name: opts.author },
    ...(opts.datePublished ? { datePublished: opts.datePublished } : {}),
    text: opts.text.slice(0, 200),
    interactionStatistic: {
      "@type": "InteractionCounter",
      interactionType: "https://schema.org/CommentAction",
      userInteractionCount: opts.replyCount,
    },
  };
}

// ─── ContactPage ─────────────────────────────────────

export function contactPageJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: "Contact CreedaVA",
    description:
      "Get in touch with CreedaVA for bilingual virtual assistant services",
    url: `${SITE}/contact`,
    // `@id` makes this merge with the canonical node rather than compete with
    // it; the extra properties are the ones that matter on a contact page.
    mainEntity: {
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: ORG_NAME,
      url: SITE,
      telephone: BUSINESS_PHONE_E164,
      email: CONTACT_MAILBOX,
      contactPoint: {
        "@type": "ContactPoint",
        telephone: BUSINESS_PHONE_E164,
        email: CONTACT_MAILBOX,
        contactType: "customer service",
        availableLanguage: ["English", "Spanish"],
      },
    },
  };
}
