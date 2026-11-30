import { getPageSEO } from "@/lib/firebase/seo";
import { breadcrumbJsonLd, faqJsonLd, serviceJsonLd } from "@/lib/utils/structured-data";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { AICitationReadiness } from "@/components/seo/ai-citation-readiness";
import { RealEstateContent } from "./real-estate-content";

export const revalidate = 3600;

/**
 * Citation paragraph text and sources for the AI-readiness block.
 *
 * Deliberately generic and verifiable: these describe *why* administrative
 * delegation works in small professional-services firms, not real-estate
 * specific claims that would need a citation we do not have. Sources are
 * limited to the two `.gov` references already used by `/services`, so no new
 * external URL is introduced without being checked.
 */
const citationParagraphs = [
  "In small professional-services firms, the same person frequently handles client contact, documentation, and scheduling, which pushes the administrative load into evenings and weekends.",
  "Delegating repeatable administrative work — listing records, follow-up sequences, and deadline tracking — is a documented productivity lever rather than a change to how the business is run.",
  "Bilingual coverage matters wherever a business serves both English- and Spanish-speaking clients, because a translated follow-up reads differently from one written in the client's language.",
  "Deadline-driven paperwork, such as certificates and renewals, fails silently when it is tracked from memory; a documented checklist is what makes the work auditable.",
];

const citationQuestions = [
  {
    question: "What work can a virtual assistant take in a real estate business?",
    answer:
      "Administrative work only: listing descriptions, asset uploads, syndication checks, lead follow-up and scheduling, and filing of contracts and disclosures. Negotiation and anything requiring a licence stays with the agent.",
  },
  {
    question: "Does supporting a real estate team require a licensed assistant?",
    answer:
      "Not for administrative tasks. Assistants in this engagement do not provide advice, negotiate, or act as agents, so no licence is required for the scope described on this page.",
  },
  {
    question: "How is bilingual coverage useful for property inquiries?",
    answer:
      "Inquiries that arrive in Spanish are answered in Spanish, and document names and statuses are transcribed consistently, which avoids the mismatch that appears when a follow-up is machine translated.",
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
  return getPageSEO("/services/real-estate", {
    title: "Virtual Assistant for Real Estate",
    description:
      "Bilingual virtual assistant support for real estate agents and small teams — listing admin, lead follow-up, and transaction paperwork handled.",
  });
}

export default async function RealEstateServicesPage() {
  const { t } = await getDictionary();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            serviceJsonLd({
              name: "Virtual Assistant Support for Real Estate",
              description:
                "Administrative virtual assistant support for real estate agents and small teams — listing management, lead follow-up, and transaction documentation.",
              url: "https://creedava.com/services/real-estate",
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
              { name: "Real estate", href: "/services/real-estate" },
            ]),
          ),
        }}
      />
      {/*
       * FAQPage markup is emitted here rather than through
       * `AICitationReadiness showSection`, because this page already renders the
       * questions visibly in `RealEstateContent`. Google requires FAQ markup to
       * be backed by visible content on the same URL, and opting into
       * `showSection` would render a second, differently styled FAQ block below
       * this one.
       */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            faqJsonLd(t.realEstate.faqItems.map((item) => ({ ...item }))),
          ),
        }}
      />

      <RealEstateContent t={t} />
      <AICitationReadiness
        path="/services/real-estate"
        title="Virtual Assistant Support for Real Estate"
        description="How administrative virtual assistant support is scoped for real estate agents and small teams, and where the licensed work begins."
        paragraphs={citationParagraphs}
        questions={citationQuestions}
        sources={citationSources}
      />
    </>
  );
}
