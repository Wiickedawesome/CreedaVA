import type { ReactNode } from "react";
import { SectorContent } from "@/components/marketing/sector-page";
import type { Dictionary } from "@/lib/i18n";

/**
 * Real estate sector page (`/services/real-estate`).
 *
 * Why this page exists: a Search Console audit on 2026-11-29 found the property
 * earning 549 impressions over 90 days from brand-misspelling queries only —
 * zero impressions for any service phrase. `/services` carried the six sector
 * blurbs as anchors on one URL, so there was no page for a buyer searching
 * "real estate virtual assistant" to land on. This was the first of those
 * sectors given its own indexable URL.
 *
 * The six blocks live in `SectorContent` so the insurance and legal pages reuse
 * the same markup instead of duplicating it. Only the copy differs.
 *
 * Constraint: the assistants are not licensed agents. Every claim is
 * administrative — listings, follow-up, filings. No advice, no negotiation, no
 * licensing.
 */
export function RealEstateContent({ t }: { t: Dictionary }): ReactNode {
  return <SectorContent copy={t.realEstate} slug="real_estate" />;
}
