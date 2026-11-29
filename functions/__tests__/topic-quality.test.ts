/**
 * Topic quality gate.
 *
 * Every case below is a keyword that was actually in the live `keywords`
 * collection on 2026-11-29 (measured), or a real query that must keep passing.
 * The job-seeker cases matter most: Google completes "bilingual virtual
 * assistant" with "jobs" before the commercial variant, so this intent is easy
 * to swallow by accident.
 */

import { describe, expect, it } from "vitest";
import {
  isBrandVariant,
  isJobSeekerIntent,
  isUsableTopic,
  normalizeTopic,
  topicRejectionReason,
} from "../src/seo/topic-quality";

describe("normalizeTopic", () => {
  it("collapses the spacing that produced duplicate rows", () => {
    // `cre va` appeared three times in `keywords` under different doc ids.
    expect(normalizeTopic("cre va")).toBe("creva");
    expect(normalizeTopic("Cre VA")).toBe("creva");
  });
});

describe("isBrandVariant", () => {
  it.each([
    "creeda", // 51 impressions — the most-typed misspelling
    "cre va",
    "crediva",
    "crevda",
    "crevada",
    "candreva",
    "creed forum",
    "credeva",
    "creventa",
    "creyda",
  ])("rejects %s", (keyword) => {
    expect(isBrandVariant(keyword)).toBe(true);
  });

  it("rejects the brand name itself, which is navigational not informational", () => {
    expect(isBrandVariant("creedava")).toBe(true);
  });

  it.each([
    "creative services",
    "credit repair for small business",
    "virtual assistant",
    "premium virtual assistant",
    "virtual assistant for small business",
  ])("keeps %s", (keyword) => {
    expect(isBrandVariant(keyword)).toBe(false);
  });
});

describe("isJobSeekerIntent", () => {
  it.each([
    "i want a job",
    "virtual assistant jobs",
    "bilingual virtual assistant jobs",
    "virtual assistant salary",
    "how to become a virtual assistant",
    "virtual assistant job description",
  ])("rejects %s", (keyword) => {
    expect(isJobSeekerIntent(keyword)).toBe(true);
  });

  it.each([
    // `hire`/`hiring` are buyer intent — the queries worth owning.
    "hire virtual assistant",
    "hiring a virtual assistant on a budget",
    "benefits of hiring a virtual assistant",
    "how to find an affordable virtual assistant",
  ])("keeps %s", (keyword) => {
    expect(isJobSeekerIntent(keyword)).toBe(false);
  });
});

describe("topicRejectionReason", () => {
  it("names each rejection so callers can log a field rather than prose", () => {
    expect(topicRejectionReason(undefined)).toBe("empty");
    expect(topicRejectionReason("   ")).toBe("empty");
    expect(topicRejectionReason("/contact")).toBe("route-path");
    expect(topicRejectionReason("ab")).toBe("too-short");
    expect(topicRejectionReason("creeda")).toBe("brand-variant");
    expect(topicRejectionReason("virtual assistant jobs")).toBe("job-seeker");
    expect(topicRejectionReason("virtual assistant for small business")).toBeNull();
  });
});

describe("isUsableTopic", () => {
  it.each([
    "virtual assistant for small business",
    "premium virtual assistant",
    "virtual assistant solutions",
    "business operations virtual assistant",
    "fractional executive assistant",
    "virtual chief of staff services",
    // Low volume, but a plausible buyer/research query — allowed on purpose.
    "compare virtual assistant pricing",
    "lead scoring models for small business",
    "bilingual virtual assistant for small business",
  ])("accepts %s", (keyword) => {
    expect(isUsableTopic(keyword)).toBe(true);
  });

  it.each(["", "creeda", "cre va", "/news", "i want a job", "ab"])(
    "rejects %s",
    (keyword) => {
      expect(isUsableTopic(keyword)).toBe(false);
    },
  );
});
