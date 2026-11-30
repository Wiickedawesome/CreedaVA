/**
 * Application version reported to crash and error telemetry.
 *
 * Crashlytics groups issues by `appVersion`, and without one every deploy's
 * errors collapse into a single undifferentiated bucket — so you can see *that*
 * something broke but not *which build* broke it.
 *
 * The value is injected at build time by `next.config.mjs` from `package.json`'s
 * `version`, which makes bumping that field the single act that separates two
 * releases. `NEXT_PUBLIC_APP_VERSION` still wins if it is set explicitly, so a
 * deploy pipeline can inject a commit SHA instead without touching this file.
 *
 * Falls back to "unknown" rather than a plausible-looking fake: a wrong version
 * label is worse than an obviously missing one.
 */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "unknown";
