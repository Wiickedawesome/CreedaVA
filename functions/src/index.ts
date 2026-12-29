/**
 * CreedaVA Cloud Functions — Main Entry
 *
 * Exports all callable/HTTP cloud functions for external service integrations.
 * These run alongside the Firebase client SDK (Firestore, Auth, AI, Data Connect).
 */

import { setGlobalOptions } from "firebase-functions/v2";
import { CONFIG } from "./config";

/**
 * Applies to every function exported below that does not set its own value.
 *
 * Without this, anything that omits `memory` inherits the platform default of
 * 256MiB — which is already below this runtime's floor. Measured 2026-12-14:
 * `firebase-admin` 13 + `firebase-functions` 7 + `nodemailer` 10 exceed 256MiB
 * at module load, so the container is killed before any handler runs. That is
 * what silently swallowed every booking notification email.
 *
 * Declaring it here means a new function cannot reintroduce the outage by
 * forgetting an option object.
 */
setGlobalOptions({ memory: CONFIG.DEFAULT_MEMORY });

// Email
export { sendEmail, sendBulkEmail } from "./email";

// Google Calendar
export { syncBookingToCalendar, updateCalendarOnBookingChange, retrySyncBooking, listCalendarEvents, getAvailableSlots } from "./calendar";

// Google Ads
export { syncCampaignData } from "./ads";

// Google Search Console
export { fetchSearchConsoleData } from "./search-console";

// Google Business Profile
export { fetchBusinessReviews, fetchBusinessInsights } from "./google-business";

// Google Analytics (GA4 Data API)
export { fetchAnalyticsReport, fetchRealtimeAnalytics } from "./google-analytics";

// Google Sheets
export { exportToSheets, generateReportSheet } from "./google-sheets";

// Google Drive
export { listDriveFiles, createClientFolder, uploadReportToDrive } from "./google-drive";

// Webhooks (forms, etc.)
export { handleFormWebhook } from "./webhooks";

// Inbox (Gmail API)
export { fetchInbox, fetchEmailMessage, listMailboxFolders, syncInboxToFirestore } from "./inbox";

// Scheduled tasks
export { dailyDigest, weeklyReport, monthlyReport } from "./scheduled-reports";
export { dailyGoogleSync } from "./scheduled-sync";
// `weeklyAISEOReview` was deleted 2026-12-11: it was a third SEO surface that
// repeated rank-history + keyword-gaps and wrote an `ai-insights` shape nothing
// read. Those signals live in `findings` and `keyword-gaps` now.
export { cleanupAnalytics, cleanupSeoCollections } from "./scheduled-cleanup";

// SEO Agent (daily skill rotation + manual trigger)
export {
  seoAgentMon,
  seoAgentMonRanks,
  seoAgentTue,
  seoAgentTueDiscover,
  seoAgentWed,
  seoAgentWedSerp,
  seoAgentThu,
  seoAgentFri,
  seoAgentSat,
  seoAgentSun,
  seoAgentRun,
} from "./seo-schedules";

// SEO Agent — background runs requested from the assistant
export { seoAgentRequestRun, onSeoRunRequested } from "./seo-run-requests";

// SEO Agent — outreach send-on-approval Firestore trigger
export { onOutreachEmailApproved } from "./seo/outreach-trigger";

// SEO — announce published posts to Google (sitemap) and IndexNow (Bing)
export { announceSitemapOnBlogPublish } from "./seo/sitemap-announce";

// SEO — re-embed a post whenever it changes, so the assistant's corpus cannot
// go stale after an edit. Without this the chat kept citing the previous body
// until someone remembered to re-run the backfill script.
export { syncBlogEmbeddings } from "./blog-embeddings";

// Report delivery — sends SEO weekly summary emails when synthesizer writes a delivery doc
export { onReportDeliveryCreated } from "./report-delivery";

// Firestore triggers (automatic sync)
export { onNewLead, onNewContact, onEmailQueued, onEmailCreatedQueued, onBookingCreated, onBookingConfirmed } from "./triggers";

// Web Search & Market Intelligence (AI access to internet)
export { webSearch, competitorSearch, industryTrends } from "./web-search";

// Satisfaction Survey (public customer feedback)
export { submitSatisfaction } from "./satisfaction";

// Integration connectivity tests
export { testIntegration, verifyAllIntegrations } from "./test-integration";
