import { getPageSEO } from "@/lib/firebase/seo";
import { breadcrumbJsonLd, faqJsonLd, serviceJsonLd } from "@/lib/utils/structured-data";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { AICitationReadiness } from "@/components/seo/ai-citation-readiness";
import { InsuranceContent } from "./insurance-content";

export const revalidate = 3600;

/**
 * Citation paragraphs for the AI-readiness block.
 *
 * Deliberately general: they describe why clerical delegation works in
 * deadline-driven firms, not insurance-specific claims that would need a
 * citation we do not have. Sources are the same two `.gov` references already
 * used by `/services` and `/services/real-estate`, so no new external URL is
 * introduced without being checked.
 */
const citationParagraphs = [
  "In small brokerages and agencies, the same person frequently handles client contact, policy records, and carrier correspondence, which pushes documentation work outside normal hours.",
  "Certificate requests and renewals are date-driven: a document that is late by a day can block a closing or leave a client uncovered, so the work fails visibly when it is tracked from memory.",
  "Delegating repeatable clerical work — data entry, document collection, and reminder tracking — keeps records complete without changing how coverage decisions are made.",
  "Bilingual coverage matters wherever a firm serves both English- and Spanish-speaking clients, because a translated follow-up reads differently from one written in the client's language.",
];

const citationQuestions = [
  {
    question: "What work can a virtual assistant take in an insurance agency?",
    answer:
      "Clerical work only: policy and endorsement data entry, certificate preparation from existing templates, claims document collection, renewal tracking, and compliance file assembly. Coverage advice, binding, underwriting, and claims adjustment stay with licensed staff.",
  },
  {
    question: "Does supporting an agency require a licensed assistant?",
    answer:
      "Not for clerical tasks. Assistants in this engagement do not advise on coverage, bind policies, or adjust claims, so no licence is required for the scope described on this page.",
  },
  {
    question: "How does renewal tracking prevent a lapse?",
    answer:
      "Expiration dates are logged when a policy is entered and reminders are raised ahead of the date, so a renewal becomes a scheduled task rather than an emergency discovered after coverage has ended.",
  },
];

const citationSources = [
  {
    label: "U.S. Small Business Administration: Hire and manage employees",
    url: "https://www.sba.gov/business-guide/manage-your-business/hire-manage-employees",
  },
  {
    label: "U.S. Bureau of Labor Statistics: Occupational outlook handbook",
    url: "https://www.bls.gov/ooh/",
  },
];

export async function generateMetadata() {
  return getPageSEO("/services/insurance", {
    title: "Virtual Assistant for Insurance Agencies",
    description:
      "Bilingual virtual assistant support for insurance brokers and agencies — policy entry, certificates of insurance, claims documentation, and renewal tracking handled.",
  });
}

export default async function InsuranceServicesPage() {
  const { t } = await getDictionary();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            serviceJsonLd({
              name: "Virtual Assistant Support for Insurance",
              description:
                "Clerical virtual assistant support for insurance brokers and agencies — policy entry, certificate issuance, claims documentation, and renewal tracking.",
              url: "https://creedava.com/services/insurance",
            }),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: "Home", href: "/" },
              { name: "Services", href: "/services" },
              { name: "Insurance", href: "/services/insurance" },
            ]),
          ),
        }}
      />
      {/* FAQPage markup must be backed by visible content on the same URL; the
          questions render inside `InsuranceContent`. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            faqJsonLd(t.insurance.faqItems.map((item) => ({ ...item }))),
          ),
        }}
      />

      <InsuranceContent t={t} />
      <AICitationReadiness
        path="/services/insurance"
        title="Virtual Assistant Support for Insurance"
        description="How clerical virtual assistant support is scoped for insurance brokers and agencies, and where licensed work begins."
        paragraphs={citationParagraphs}
        questions={citationQuestions}
        sources={citationSources}
      />
    </>
  );
}
