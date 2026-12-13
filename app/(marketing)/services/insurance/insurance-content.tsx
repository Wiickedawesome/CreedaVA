import type { ReactNode } from "react";
import { SectorContent } from "@/components/marketing/sector-page";
import type { Dictionary } from "@/lib/i18n";

/**
 * Insurance sector page (`/services/insurance`).
 *
 * Exists because the campaign bids on `insurance virtual assistant` (170/mo,
 * LOW competition) and `virtual legal assistant` (390/mo) and had no matching
 * landing page — the keyword went to `/services`, a general list.
 *
 * Constraint: assistants are not licensed agents or adjusters. Every claim is
 * clerical — policy entry, certificates, document collection, renewals.
 */
export function InsuranceContent({ t }: { t: Dictionary }): ReactNode {
  return <SectorContent copy={t.insurance} slug="insurance" />;
}
