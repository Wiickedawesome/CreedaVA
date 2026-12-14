import { getPageSEO } from "@/lib/firebase/seo";
import { breadcrumbJsonLd, faqJsonLd, jsonLdHtml, serviceJsonLd } from "@/lib/utils/structured-data";
import { getDictionary } from "@/lib/i18n/get-dictionary";
import { AICitationReadiness } from "@/components/seo/ai-citation-readiness";
import { LegalContent } from "./legal-content";

export const revalidate = 3600;

/**
 * Citation paragraphs for the AI-readiness block.
 *
 * Deliberately general: they describe why clerical delegation works in small
 * firms, not legal claims that would need an authority we do not have. Sources
 * are the same two `.gov` references already used by `/services` and
 * `/services/real-estate`.
 */
const citationParagraphs = [
  "In solo practices and small firms, the same person frequently handles client intake, document production, and deadline tracking, which pushes clerical work into evenings and weekends.",
  "Deadline-driven work — filings, responses, and limitation dates — fails silently when it is tracked from memory; a single docketed calendar with reminders is what makes it auditable.",
  "Delegating repeatable clerical work, such as filing, indexing, and document formatting, protects billable hours without changing who gives legal advice.",
  "Bilingual coverage matters wherever a firm serves both English- and Spanish-speaking clients, because a translated intake or follow-up reads differently from one written in the client's language.",
];

const citationQuestions = [
  {
    question: "What work can a virtual assistant take in a law firm?",
    answer:
      "Clerical and document work only: matter file organisation, docketing and deadline tracking, document formatting, exhibit indexing, and client intake collection. Legal advice, strategy, and court appearances stay with a licensed attorney.",
  },
  {
    question: "Does supporting a law firm require a paralegal qualification?",
    answer:
      "Not for clerical tasks. Assistants in this engagement provide administrative and document support and do not give legal advice or exercise independent judgement on a matter, so no legal qualification is required for the scope described on this page.",
  },
  {
    question: "How does docketing reduce the risk of a missed deadline?",
    answer:
      "Every date is entered from the source document into one calendar with reminders set ahead of time, and a weekly review shows what falls due, so a deadline is visible before it is urgent.",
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
  return getPageSEO("/services/legal", {
    title: "Virtual Assistant for Law Firms",
    description:
      "Bilingual virtual assistant support for solo practitioners and small firms — matter filing, docketing, and document preparation handled.",
  });
}

export default async function LegalServicesPage() {
  const { t } = await getDictionary();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(
            serviceJsonLd({
              name: "Virtual Assistant Support for Legal",
              description:
                "Clerical virtual assistant support for solo practitioners and small law firms — matter filing, docketing, and document preparation.",
              url: "https://creedava.com/services/legal",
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
              { name: "Legal", href: "/services/legal" },
            ]),
          ),
        }}
      />
      {/* FAQPage markup must be backed by visible content on the same URL; the
          questions render inside `LegalContent`. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml(faqJsonLd(t.legal.faqItems.map((item) => ({ ...item })))),
        }}
      />

      <LegalContent t={t} />
      <AICitationReadiness
        path="/services/legal"
        title="Virtual Assistant Support for Legal"
        description="How clerical virtual assistant support is scoped for solo practitioners and small law firms, and where attorney work begins."
        paragraphs={citationParagraphs}
        questions={citationQuestions}
        sources={citationSources}
      />
    </>
  );
}
