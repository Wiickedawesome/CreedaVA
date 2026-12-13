import type { ReactNode } from "react";
import { SectorContent } from "@/components/marketing/sector-page";
import type { Dictionary } from "@/lib/i18n";

/**
 * Small-business sector page (`/services/small-business`).
 *
 * Largest measured opportunity of the four sectors: `virtual assistant for
 * small business` runs 1,300/mo at LOW competition and `virtual administrative
 * assistant` 1,000/mo, against 390/mo for legal and 170/mo for insurance.
 *
 * Constraint: the copy deliberately never uses "admin support" or "remote admin
 * assistant" — those 2,400/mo head terms are people looking for a job, not a
 * buyer, and are blocked in the Ads account as negatives.
 */
export function SmallBusinessContent({ t }: { t: Dictionary }): ReactNode {
  return <SectorContent copy={t.smallBusiness} slug="small_business" />;
}
