import type { ReactNode } from "react";
import { Bloom, CtaLink, Eyebrow, Section, SectionHeading } from "@/components/marketing/primitives";
import type { Dictionary } from "@/lib/i18n";

/**
 * Real estate sector page (`/services/real-estate`).
 *
 * Server Component: every section is static, so the route ships no client JS.
 *
 * Why this page exists: a Search Console audit on 2026-11-29 found the property
 * earning 549 impressions over 90 days from brand-misspelling queries only —
 * zero impressions for any service phrase. `/services` carried the six sector
 * blurbs as anchors on one URL, so there was no page for a buyer searching
 * "real estate virtual assistant" to land on. This is the first of those sectors
 * given its own indexable URL.
 *
 * Design follows `/pricing`: soft `--mk-radius-lg` cards, pill CTAs, one navy
 * closing slab. Nothing new was invented, because the sector sections already
 * live inside `services.industries` and the page should not look like a
 * different site.
 *
 * Constraint: the assistants are not licensed agents. Every claim here is
 * administrative — listings, follow-up, filings. No advice, no negotiation, no
 * licensing. Wording was chosen to keep that line visible rather than implied,
 * because implying otherwise would be a misrepresentation to a regulated buyer.
 */

type Copy = Dictionary["realEstate"];

const TICK = (tone: "light" | "dark"): ReactNode => (
  <span
    aria-hidden="true"
    className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
      tone === "dark" ? "bg-mk-accent/20 text-mk-accent" : "bg-mk-accent-soft text-mk-brand"
    }`}
  >
    <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
    </svg>
  </span>
);

function Hero({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section tone="paper">
      <div className="max-w-3xl">
        <Eyebrow>{copy.eyebrow}</Eyebrow>

        <h1 className="mt-4 font-display text-[clamp(2.4rem,6vw,4.5rem)] font-extrabold leading-[0.98] tracking-[-0.045em] text-mk-ink">
          {copy.heroTitle} <span className="text-mk-brand">{copy.heroTitleHighlight}</span>
        </h1>

        <p className="mt-6 max-w-[54ch] text-[1.02rem] leading-[1.7] text-mk-ink-soft sm:text-[1.08rem]">
          {copy.heroDesc}
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <CtaLink href="/join" variant="primary" analytics="real_estate_hero_join">
            {copy.heroCtaPrimary}
          </CtaLink>
          <CtaLink href="/pricing" variant="outline" analytics="real_estate_hero_pricing">
            {copy.heroCtaSecondary}
          </CtaLink>
        </div>
      </div>
    </Section>
  );
}

function WorkAreas({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section id="work" tone="white">
      <SectionHeading
        eyebrow={copy.workEyebrow}
        title={copy.workTitle}
        lede={copy.workDesc}
      />

      <div className="mt-12 grid grid-cols-1 items-stretch gap-5 md:grid-cols-3 lg:gap-6">
        {copy.workAreas.map((area) => (
          <article
            key={area.title}
            className="flex flex-col rounded-(--mk-radius-lg) border border-mk-line bg-mk-white p-6 transition duration-200 hover:-translate-y-0.5 hover:border-mk-brand/25 hover:shadow-(--mk-shadow-card) sm:p-7"
          >
            <h3 className="font-display text-[1.25rem] font-extrabold tracking-[-0.02em] text-mk-ink">
              {area.title}
            </h3>
            <p className="mt-2 text-[0.9rem] leading-[1.65] text-mk-ink-soft">{area.desc}</p>

            {/* `flex-1` keeps the three columns balanced whatever the item count. */}
            <ul className="mt-6 flex-1 space-y-2.5 border-t border-mk-line pt-6">
              {area.items.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  {TICK("light")}
                  <span className="text-[0.86rem] leading-snug text-mk-ink-soft">{item}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </Section>
  );
}

function Week({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section tone="paper">
      <SectionHeading eyebrow={copy.weekEyebrow} title={copy.weekTitle} lede={copy.weekDesc} />

      <ol className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        {copy.weekSteps.map((step, index) => (
          <li
            key={step.title}
            className="rounded-(--mk-radius-lg) border border-mk-line bg-mk-white p-6"
          >
            <span
              aria-hidden="true"
              className="grid h-8 w-8 place-items-center rounded-full bg-mk-accent-soft font-display text-[0.85rem] font-bold tabular-nums text-mk-brand"
            >
              {index + 1}
            </span>
            <h3 className="mt-4 font-display text-[1.02rem] font-bold tracking-[-0.01em] text-mk-ink">
              {step.title}
            </h3>
            <p className="mt-2 text-[0.86rem] leading-[1.6] text-mk-ink-soft">{step.desc}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Included({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section tone="white">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
        <div>
          <SectionHeading
            eyebrow={copy.includesEyebrow}
            title={copy.includesTitle}
            lede={copy.includesNote}
          />
        </div>

        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {copy.includes.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 rounded-(--mk-radius-lg) border border-mk-line bg-mk-paper p-4"
            >
              {TICK("light")}
              <span className="text-[0.88rem] leading-snug text-mk-ink-soft">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

function Faq({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section id="faq" tone="paper">
      <SectionHeading eyebrow={copy.faqEyebrow} title={copy.faqTitle} />

      {/*
       * Native <details> rather than a client accordion: the panel needs no
       * JavaScript, works before hydration, and keeps the answer text in the DOM
       * for crawlers — which is the entire point of this page.
       */}
      <div className="mt-10 max-w-3xl space-y-3">
        {copy.faqItems.map((item) => (
          <details
            key={item.question}
            className="group rounded-(--mk-radius-lg) border border-mk-line bg-mk-white px-5 py-4"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-[0.98rem] font-bold text-mk-ink">
              {item.question}
              <span
                aria-hidden="true"
                className="shrink-0 text-mk-brand transition group-open:rotate-45"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M12 5v14M5 12h14"
                  />
                </svg>
              </span>
            </summary>
            <p className="mt-3 text-[0.9rem] leading-[1.7] text-mk-ink-soft">{item.answer}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

function Closing({ copy }: { copy: Copy }): ReactNode {
  return (
    <Section tone="deep">
      <div className="relative mx-auto max-w-2xl text-center">
        <Bloom className="-left-24 -top-24 h-72 w-72 rounded-full bg-mk-accent/20 blur-[90px]" />

        <div className="relative">
          <h2 className="font-display text-[clamp(1.8rem,4vw,2.8rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-mk-paper">
            {copy.closingTitle}
          </h2>
          <p className="mx-auto mt-5 max-w-[52ch] text-[1rem] leading-[1.7] text-mk-paper/75">
            {copy.closingDesc}
          </p>
          <div className="mt-8 flex justify-center">
            <CtaLink href="/join" variant="light" analytics="real_estate_closing_join">
              {copy.closingCta}
            </CtaLink>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function RealEstateContent({ t }: { t: Dictionary }): ReactNode {
  return (
    <>
      <Hero copy={t.realEstate} />
      <WorkAreas copy={t.realEstate} />
      <Week copy={t.realEstate} />
      <Included copy={t.realEstate} />
      <Faq copy={t.realEstate} />
      <Closing copy={t.realEstate} />
    </>
  );
}
