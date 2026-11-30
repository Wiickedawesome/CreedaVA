"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { AdminTabs } from "@/components/admin";
import { SeoAgentDashboard } from "../agent-dashboard";
import BriefsSection from "./briefs-section";

/**
 * The agent overview, its run history, and the briefs it wrote.
 *
 * Findings are deliberately absent: an on-page issue is a fact about a path and
 * a keyword issue is a fact about a query, so each is listed on the page that
 * owns that thing. Listing them again here only made it harder to tell where a
 * finding came from.
 *
 * Labels stay short because the page title already says "Agent" — the tab
 * strip is for switching, not for restating context.
 *
 * The old `digest` tab was removed: it surfaced general AI weekly reports, not
 * the SEO synthesizer's report, and the real digest is emailed and fed to
 * Creeda AI. Legacy `?tab=digest` links fall back to the agent overview.
 */
const SUB_TABS = [
  { label: "Agent", value: "agent" },
  { label: "Recent runs", value: "runs" },
  { label: "Briefs", value: "briefs" },
];

const VALID_TABS = new Set(SUB_TABS.map((t) => t.value));

export default function AgentHubSection() {
  // `?tab=` makes a sub-tab linkable — the retired /admin/seo/briefs route
  // redirects here instead of to run history.
  const searchParams = useSearchParams();
  const requested = searchParams?.get("tab") ?? "";
  const [tab, setTab] = useState(VALID_TABS.has(requested) ? requested : "agent");

  return (
    <div className="space-y-6">
      <AdminTabs tabs={SUB_TABS} activeTab={tab} onChange={setTab} />
      {tab === "briefs" ? (
        <BriefsSection />
      ) : (
        <SeoAgentDashboard view={tab === "runs" ? "runs" : "agent"} />
      )}
    </div>
  );
}
