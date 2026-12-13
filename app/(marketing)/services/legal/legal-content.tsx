import type { ReactNode } from "react";
import { SectorContent } from "@/components/marketing/sector-page";
import type { Dictionary } from "@/lib/i18n";

/**
 * Legal sector page (`/services/legal`).
 *
 * Exists because the campaign bids on `virtual legal assistant` (390/mo,
 * MEDIUM competition) and had no matching landing page.
 *
 * Constraint: assistants are not lawyers or paralegals. Every claim is clerical
 * — filing, docketing, document preparation for review.
 */
export function LegalContent({ t }: { t: Dictionary }): ReactNode {
  return <SectorContent copy={t.legal} slug="legal" />;
}
