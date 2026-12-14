/**
 * Centralized configuration constants for Cloud Functions.
 * Single source of truth for regions, timezones, and shared values.
 */

export const CONFIG = {
  /** Default region for all Cloud Functions */
  REGION: "us-east4" as const,

  /** Timezone for scheduled functions (Belize = UTC-6, no DST) */
  TIMEZONE: "America/Belize" as const,

  /** GA4 Property ID (numeric, e.g., "524822766") */
  GA4_PROPERTY_ID: "524822766" as const,

  /**
   * Default memory allocation for every function.
   *
   * 256MiB was never enough: measured 2026-12-13/14, `firebase-admin` 13 +
   * `firebase-functions` 7 + `nodemailer` 10 already exceed it at module load,
   * so EVERY function died with "Memory limit of 256 MiB exceeded" before it
   * could run a line of handler code — including `onEmailCreatedQueued`, which
   * is why booking notification emails were silently never sent for months.
   * Confirmed sufficient: every function already at 512MiB appears in none of
   * the OOM logs, while every 256MiB one does.
   */
  DEFAULT_MEMORY: "512MiB" as const,

  /** Default timeout for callable functions (seconds) */
  DEFAULT_TIMEOUT: 60,

  /** Extended timeout for heavy operations (seconds) */
  EXTENDED_TIMEOUT: 300,

  /** Memory for heavy operations */
  HEAVY_MEMORY: "512MiB" as const,

  /**
   * Outbound identity for scheduled digests and reports.
   *
   * Reports are operational mail to the team, so they should not carry a
   * personal address. This must be one of `BUSINESS_ADDRESSES` (or a verified
   * Gmail "Send mail as" alias) or Gmail silently rewrites the From header
   * back to the authenticated account.
   */
  REPORT_SENDER: "feedback@creedava.com" as const,

  /**
   * Inbox that receives internal operational mail: digests, reports and
   * CRM notifications. This is the real Google Workspace group — the singular
   * `admin@creedava.com` is not a configured mailbox and bounces.
   */
  ADMIN_RECIPIENT: "admins@creedava.com" as const,

  /**
   * Outbound identity for CRM/notification mail (new lead, contact, booking).
   * Must never be the authenticated account: `config.user` is a personal
   * address, and asserting it makes every operational email look personal.
   */
  NOTIFICATION_SENDER: "contact@creedava.com" as const,

  /** Firestore batch size for bulk operations */
  BATCH_SIZE: 500,

  /** Analytics data retention (days) */
  ANALYTICS_RETENTION_DAYS: 90,
} as const;

/** Type-safe access to config values */
export type ConfigKey = keyof typeof CONFIG;

/** Pre-built function option objects for common use cases */
export const functionOptions = {
  default: {
    region: CONFIG.REGION,
    memory: CONFIG.DEFAULT_MEMORY,
    timeoutSeconds: CONFIG.DEFAULT_TIMEOUT,
  },
  sync: {
    region: CONFIG.REGION,
    memory: CONFIG.HEAVY_MEMORY,
    timeoutSeconds: CONFIG.EXTENDED_TIMEOUT,
  },
  scheduled: {
    region: CONFIG.REGION,
    timeZone: CONFIG.TIMEZONE,
    memory: CONFIG.DEFAULT_MEMORY,
  },
  scheduledHeavy: {
    region: CONFIG.REGION,
    timeZone: CONFIG.TIMEZONE,
    memory: CONFIG.HEAVY_MEMORY,
    timeoutSeconds: CONFIG.EXTENDED_TIMEOUT,
  },
} as const;