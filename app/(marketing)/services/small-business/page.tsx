import { getPageSEO } from "@/lib/firebase/seo";
import { breadcrumbJsonLd, faqJsonLd, jsonLdHtml, serviceJsonLd } from "@/lib/utils/structured-data";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { AICitationReadiness } from "@/components/seo/ai-citation-readiness";
import { SmallBusinessContent } from "./small-business-content";

export const revalidate = 3600;

/**
 * Citation paragraphs for the AI-readiness block.
 *
 * Deliberately general: they describe why clerical delegation works in an
 * owner-led business, not claims about how much time a business loses that we
 * have no study for. Sources are the same two `.gov` references already used by
 * `/services`, `/services/real-estate`, `/services/insurance`, and
 * `/services/legal`, so no new external URL is introduced unchecked.
 */
const citationParagraphs = [
  "In owner-led businesses, the same person answers the phone, sends the invoice, and does the delivery, so administrative work is completed in whatever time remains after the day's billable work.",
  "Administrative work fails quietly: an invoice that is not chased, a lead that is not answered, and a record that is not updated each look like an ordinary day until they compound.",
  "Delegating repeatable clerical work — inbox triage, data entry, and invoice follow-up — keeps the week stable without changing who makes decisions or sets prices.",
  "Bilingual coverage matters wherever a business serves both English- and Spanish-speaking customers, because a translated follow-up reads differently from one written in the customer's language.",
];

const citationQuestions = [
  {
    question: "What can a virtual assistant take on in a small business?",
    answer:
      "Administrative work only: inbox triage, calendar management, data entry and CRM updates, document preparation, invoice issuance and follow-up, and customer correspondence. Decisions, pricing, and anything that needs the owner's judgement stay with the owner.",
  },
  {
    question: "How many hours does a small business need?",
    answer:
      "It depends on what is being delegated. Hours are set by the plan chosen and quoted for the business, so a few hours a week is a valid starting point and the plan can change as volume changes.",
  },
  {
    question: "Does delegating admin require new software?",
    answer:
      "No. The assistant works inside the tools the business already uses, and the way those tools are used is documented once during onboarding rather than requiring a migration.",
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
  return getPageSEO("/services/small-business", {
    title: "Virtual Assistant for Small Business",
    description:
      "Bilingual virtual assistant support for owner-led businesses — inbox, calendar, data entry, and invoice follow-up handled, without a full-time hire.",
  });
}

export default async function SmallBusinessServicesPage() {
  const { t } = await getDictionary();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(
            serviceJsonLd({
              name: "Virtual Assistant Support for Small Business",
              description:
                "Administrative virtual assistant support for owner-led businesses — inbox and calendar management, data entry, and invoice follow-up.",
              url: "https://creedava.com/services/small-business",
            }),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(
            breadcrumbJsonLd([
              { name: "Home", href: "/" },
              { name: "Services", href: "/services" },
              { name: "Small business", href: "/services/small-business" },
            ]),
          ),
        }}
      />
      {/* FAQPage markup must be backed by visible content on the same URL; the
          questions render inside `SmallBusinessContent`. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(faqJsonLd(t.smallBusiness.faqItems.map((item) => ({ ...item })))),
        }}
      />

      <SmallBusinessContent t={t} />
      <AICitationReadiness
        path="/services/small-business"
        title="Virtual Assistant Support for Small Business"
        description="How administrative virtual assistant support is scoped for owner-led businesses, and what stays with the owner."
        paragraphs={citationParagraphs}
        questions={citationQuestions}
        sources={citationSources}
      />
    </>
  );
}
