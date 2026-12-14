import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { BackToTop } from "@/components/layout/back-to-top";
import { ForceTheme } from "@/components/layout/force-theme";
import Script from "next/script";
import { Suspense } from "react";
import { jsonLdHtml, ORGANIZATION } from "@/lib/utils/structured-data";

import { GtagPageViews } from "@/components/layout/gtag-pageviews";
import { GlobalAnalytics } from "@/components/layout/global-analytics";
import { WebVitalsReporter } from "@/components/layout/web-vitals-reporter";
import { FirebaseInit } from "@/lib/firebase/firebase-init";
import { LanguageProvider } from "@/lib/i18n";

// Use the Firebase measurement ID (set in apphosting.yaml) as the single source of truth.
// NEXT_PUBLIC_GA_MEASUREMENT_ID is accepted as an override for non-Firebase deploys.
const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
  process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ||
  "";

// Canonical URLs and bilingual hreflang alternates are page-specific and are
// emitted by each page's `generateMetadata` (see `pageAlternates` in lib/firebase/seo.ts).

/**
 * JSON-LD Organization structured data for Google rich results.
 *
 * This is the single canonical node — it lives in `lib/utils/structured-data.ts`
 * so its `@id` matches every reference to it. It used to be a hand-written copy
 * here with a different payload from the one the schema helpers embedded, which
 * meant every page published two competing descriptions of the same company.
 */
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <LanguageProvider>
      {/* App Check must initialize before any Firestore writes (analytics tracking). */}
      <FirebaseInit />
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="gtag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
// GtagPageViews owns page views: this config must not also send one, or the
// first navigation is counted twice. See components/layout/gtag-pageviews.tsx.
gtag('config', '${GA_MEASUREMENT_ID}', { send_page_view: false });`}
      </Script>
      <Suspense fallback={null}>
        <GtagPageViews gaId={GA_MEASUREMENT_ID} />
      </Suspense>
      <Suspense fallback={null}>
        <GlobalAnalytics />
        <WebVitalsReporter />
      </Suspense>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml({
            "@context": "https://schema.org",
            ...ORGANIZATION,
          }),
        }}
      />
      <div>
        {/* Admin toggles <html data-theme>; clear it so public pages never inherit dark. */}
        <ForceTheme theme="light" />
        <Navbar />
        <main id="main-content" className="min-h-screen">{children}</main>
        <Footer />
        <BackToTop />
      </div>
    </LanguageProvider>
  );
}
