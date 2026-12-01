"use client";

import { useState, useEffect, useMemo } from "react";
import { useCollection } from "@/hooks/useCollection";
import {
  PageHeader,
  StatCard,
  DashboardSection,
  AIPromptButton,
  LoadError,
} from "@/components/admin";
import { TrafficChart } from "@/components/admin/traffic-chart";
import { fetchAnalyticsEvents } from "@/lib/firebase/analytics";
import { cloudFetchBusinessReviews } from "@/lib/firebase/cloud-functions";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Lead, Customer, Booking } from "@/lib/types/crm";

// ─── SVG Chart Components ────────────────────────────

function GaugeChart({ value, label }: { value: number; label: string }) {
  const radius = 80;
  const circumference = Math.PI * radius;
  const filled = (value / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <svg width="200" height="120" viewBox="0 0 200 120" className="max-w-full h-auto">
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          stroke="var(--gray-20)"
          strokeWidth="20"
          strokeLinecap="round"
        />
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
        />
        <text
          x="100"
          y="95"
          textAnchor="middle"
          className="gauge-value-text"
        >
          {value}%
        </text>
      </svg>
      <p className="text-sm text-gray-50 mt-1">{label}</p>
    </div>
  );
}

function SparklineChart({
  data,
  color = "var(--primary)",
}: {
  data: number[];
  color?: string;
}) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const width = 200;
  const height = 56;
  const pad = 4;

  const points = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return `${x},${y}`;
  });
  const fill = [
    `${pad},${height - pad}`,
    ...points,
    `${width - pad},${height - pad}`,
  ];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto"
    >
      <polygon points={fill.join(" ")} fill={color} opacity="0.08" />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ─── Dashboard Page ──────────────────────────────────

export default function AdminDashboardPage() {

  const {
    data: leads,
    loading: ll,
    error: leadsError,
    refetch: refetchLeads,
  } = useCollection<Lead>("leads", {
    orderByField: "createdAt",
  });
  const {
    data: customers,
    loading: cl,
    error: customersError,
    refetch: refetchCustomers,
  } = useCollection<Customer>("customers", { orderByField: "createdAt" });
  const {
    data: bookings,
    loading: bl,
    error: bookingsError,
    refetch: refetchBookings,
  } = useCollection<Booking>("bookings", { orderByField: "createdAt" });

  // A failed read leaves the array empty, which is indistinguishable from a real
  // empty pipeline. Every figure below is derived from those arrays, so on error
  // each one must read "unknown" rather than a confident zero — an admin who sees
  // "0 leads" believes the data is gone.
  const leadsUnavailable = Boolean(leadsError);
  const customersUnavailable = Boolean(customersError);
  const bookingsUnavailable = Boolean(bookingsError);
  const readFailed = leadsUnavailable || customersUnavailable || bookingsUnavailable;

  const retryFailedReads = () => {
    if (leadsUnavailable) refetchLeads();
    if (customersUnavailable) refetchCustomers();
    if (bookingsUnavailable) refetchBookings();
  };

  const loading = ll || cl || bl;

  // ─── Google sync status ────────────────────────────
  const [syncLog, setSyncLog] = useState<{ type: string; completedAt: string; results: { service: string; status: string; detail?: string }[] } | null>(null);
  const [reviews, setReviews] = useState<{ count: number; loading: boolean }>({ count: 0, loading: false });
  // Both reads below are best-effort. Their failures are tracked separately so the
  // panels can say "could not load" instead of "no data yet" — the same false
  // negative as the collection cards.
  const [syncUnavailable, setSyncUnavailable] = useState(false);
  const [reviewsUnavailable, setReviewsUnavailable] = useState(false);

  useEffect(() => {
    getDoc(doc(db, "sync-log", "latest")).then((snap) => {
      if (snap.exists()) setSyncLog(snap.data() as typeof syncLog);
    }).catch(() => setSyncUnavailable(true));

    // Load review count from cached business-reviews
    import("firebase/firestore").then(({ collection, getDocs }) => {
      getDocs(collection(db, "business-reviews")).then((snap) => {
        setReviews({ count: snap.size, loading: false });
      }).catch(() => setReviewsUnavailable(true));
    });
  }, []);

  async function handleSyncReviews() {
    setReviews((r) => ({ ...r, loading: true }));
    try {
      const result = await cloudFetchBusinessReviews();
      if (result.success) {
        setReviews({ count: result.reviewCount, loading: false });
        setReviewsUnavailable(false);
      }
    } catch {
      setReviews((r) => ({ ...r, loading: false }));
      setReviewsUnavailable(true);
    }
  }

  // ─── Traffic data from Firestore analytics ─────────
  const [trafficData, setTrafficData] = useState<{ label: string; value: number }[]>([]);
  const [trafficUnavailable, setTrafficUnavailable] = useState(false);

  useEffect(() => {
    fetchAnalyticsEvents(30)
      .then(({ events }) => {
        // Group page_view events by date
        const dateMap: Record<string, number> = {};
        const now = new Date();
        // Pre-fill last 14 days
        for (let i = 13; i >= 0; i--) {
          const d = new Date(now);
          d.setDate(d.getDate() - i);
          dateMap[d.toISOString().slice(5, 10)] = 0; // MM-DD
        }
        events
          .filter((e) => e.eventType === "page_view")
          .forEach((e) => {
            const key = e.timestamp.slice(5, 10);
            if (key in dateMap) dateMap[key]++;
          });
        setTrafficData(
          Object.entries(dateMap).map(([label, value]) => ({ label, value })),
        );
      })
      .catch(() => {
        setTrafficData([]);
        setTrafficUnavailable(true);
      });
  }, []);

  // ─── Computed metrics ──────────────────────────────
  const activeCustomers = useMemo(
    () => customers.filter((c) => c.status === "active"),
    [customers],
  );
  const mrr = useMemo(
    () => activeCustomers.reduce((s, c) => s + (c.monthlyValue || 0), 0),
    [activeCustomers],
  );

  const pendingBookings = useMemo(
    () => bookings.filter((b) => b.status === "pending"),
    [bookings],
  );

  const wonRate = useMemo(() => {
    const closed = leads.filter(
      (l) => l.status === "won" || l.status === "lost",
    );
    if (closed.length === 0) return 0;
    return Math.round(
      (closed.filter((l) => l.status === "won").length / closed.length) * 100,
    );
  }, [leads]);


  // Sparkline data (simulate weekly distribution from totals)
  const leadsSparkline = useMemo(() => {
    if (leads.length === 0) return [0, 0, 0, 0, 0, 0, 0];
    return Array.from({ length: 7 }, (_, i) =>
      Math.max(
        0,
        Math.round(leads.length / 7 + (Math.sin(i) * leads.length) / 14),
      ),
    );
  }, [leads]);

  const revenueSparkline = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) =>
      Math.max(0, Math.round(mrr + (Math.cos(i) * mrr) / 5)),
    );
  }, [mrr]);



  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description="Business performance overview and analytics"
        actions={
          <div className="flex items-center gap-3">
            <AIPromptButton
              section="Creeda AI"
              description="Ask anything about the whole business — leads, customers, bookings, campaigns, content, SEO, and the forum. Creeda AI has full data access and remembers past conversations."
              placeholder="e.g. What should we focus on this week to grow revenue?"
            />
          </div>
        }
      />


          {/* A failed read must be announced once, up here, so every panel below
              reads "unknown" rather than "zero" without explanation. */}
          {readFailed && (
            <LoadError
              message={
                [
                  leadsUnavailable && "leads",
                  customersUnavailable && "customers",
                  bookingsUnavailable && "bookings",
                ]
                  .filter(Boolean)
                  .join(", ") + " could not be read."
              }
              onRetry={retryFailedReads}
            />
          )}

          {/* Row 1 — Stat cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total Leads"
              value={leadsUnavailable ? "—" : leads.length.toString()}
              badge={
                leadsUnavailable
                  ? "unavailable"
                  : leads.filter((l) => l.status === "new").length > 0
                    ? `${leads.filter((l) => l.status === "new").length} new`
                    : undefined
              }
              trend={
                !leadsUnavailable && wonRate > 0
                  ? { value: wonRate, positive: true }
                  : undefined
              }
            />
            <StatCard
              label="Active Clients"
              value={customersUnavailable ? "—" : activeCustomers.length.toString()}
              badge={customersUnavailable ? "unavailable" : `${customers.length} total`}
              trend={
                !customersUnavailable && activeCustomers.length > 0
                  ? {
                      value: Math.round(
                        (activeCustomers.length /
                          Math.max(customers.length, 1)) *
                          100,
                      ),
                      positive: true,
                    }
                  : undefined
              }
            />
            <StatCard
              label="Monthly Revenue"
              value={customersUnavailable ? "—" : `$${mrr.toLocaleString()}`}
              badge={customersUnavailable ? "unavailable" : "MRR"}
            />
            <StatCard
              label="Pending Bookings"
              value={bookingsUnavailable ? "—" : pendingBookings.length.toString()}
              badge={bookingsUnavailable ? "unavailable" : `${bookings.length} total`}
            />
          </div>

          {/* Row 2 — Three chart panels */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Conversion gauge. A 0% gauge on a failed read is the most
                misleading figure on the page, so it is replaced outright. */}
            <DashboardSection title="Conversion Rate">
              {leadsUnavailable ? (
                <p className="text-sm text-gray-50 text-center py-8">
                  Conversion cannot be calculated while leads are unavailable
                </p>
              ) : (
                <>
                  <div className="flex items-center gap-3 mb-3">
                    <span className="flex items-center gap-1.5 text-xs text-gray-50">
                      <span className="h-2.5 w-2.5 rounded-full bg-primary inline-block" />
                      Achieved
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-gray-50">
                      <span className="h-2.5 w-2.5 rounded-full bg-gray-20 inline-block" />
                      Remaining
                    </span>
                  </div>
                  <GaugeChart value={wonRate} label="Lead-to-customer conversion" />
                </>
              )}
            </DashboardSection>

            {/* Traffic over time */}
            <DashboardSection title="Traffic Over Time">
              {trafficUnavailable ? (
                <p className="text-sm text-gray-50 text-center py-8">
                  Traffic data could not be loaded
                </p>
              ) : trafficData.length > 1 && trafficData.some((d) => d.value > 0) ? (
                <TrafficChart data={trafficData} unit="page views" />
              ) : (
                <p className="text-sm text-gray-50 text-center py-8">
                  No traffic data yet
                </p>
              )}
            </DashboardSection>

            {/* Sparkline trends */}
            <DashboardSection title="Trends">
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-gray-50">Lead Volume</span>
                    <span className="text-xs font-medium text-gray-80">
                      {leadsUnavailable ? "—" : leads.length}
                    </span>
                  </div>
                  {!leadsUnavailable && (
                    <SparklineChart data={leadsSparkline} color="var(--primary)" />
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-gray-50">Revenue</span>
                    <span className="text-xs font-medium text-gray-80">
                      {customersUnavailable ? "—" : `$${mrr.toLocaleString()}`}
                    </span>
                  </div>
                  {!customersUnavailable && (
                    <SparklineChart data={revenueSparkline} color="var(--chart-5)" />
                  )}
                </div>
              </div>
            </DashboardSection>
          </div>

          {/* Row 3 — Summary, Activity, Sync, Quick Actions */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <DashboardSection title="Revenue Summary">
              <div className="space-y-3">
                {[
                  {
                    label: "Monthly Revenue",
                    value: customersUnavailable
                      ? "—"
                      : `$${mrr.toLocaleString()}`,
                  },
                  {
                    label: "Annual Projected",
                    value: customersUnavailable
                      ? "—"
                      : `$${(mrr * 12).toLocaleString()}`,
                  },
                  {
                    label: "Avg. Client Value",
                    value: customersUnavailable
                      ? "—"
                      : activeCustomers.length > 0
                        ? `$${Math.round(mrr / activeCustomers.length).toLocaleString()}`
                        : "$0",
                  },
                  {
                    label: "Total Bookings",
                    value: bookingsUnavailable ? "—" : bookings.length.toString(),
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between py-1.5 border-b border-gray-10 last:border-0"
                  >
                    <span className="text-sm text-gray-60">{item.label}</span>
                    <span className="text-sm font-semibold text-gray-90">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </DashboardSection>

            <DashboardSection
              title="Recent Activity"
              action={
                <a
                  href="/admin/leads"
                  className="text-xs font-medium text-primary hover:text-primary-light"
                >
                  View all &rarr;
                </a>
              }
            >
              {leadsUnavailable ? (
                <p className="text-sm text-gray-50 text-center py-6">
                  Recent activity could not be loaded
                </p>
              ) : leads.length === 0 ? (
                <p className="text-sm text-gray-50 text-center py-6">
                  No recent activity
                </p>
              ) : (
                <div className="space-y-2">
                  {leads.slice(0, 3).map((lead) => (
                    <div
                      key={lead.id}
                      className="flex items-center gap-2.5 py-1.5"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">
                        {lead.name
                          .split(" ")
                          .map((n) => n[0])
                          .join("")
                          .slice(0, 2)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-80 truncate">
                          {lead.name}
                        </p>
                        <p className="text-xs text-gray-50">New lead</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </DashboardSection>

            <DashboardSection title="Google Sync">
              <div className="space-y-2">
                {syncLog ? (
                  <>
                    <p className="text-xs text-gray-50">
                      Last sync: {new Date(syncLog.completedAt).toLocaleString()}
                    </p>
                    <div className="space-y-1.5">
                      {(syncLog.results || []).map((r) => (
                        <div key={r.service} className="flex items-center justify-between text-sm">
                          <span className="text-gray-70">{r.service}</span>
                          <span className={r.status === "ok" ? "text-success-text text-xs font-medium" : "text-error-text text-xs"}>
                            {r.status === "ok" ? `✓ ${r.detail || "synced"}` : `✗ ${r.detail || "failed"}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : syncUnavailable ? (
                  <p className="text-sm text-gray-50">Sync status could not be loaded</p>
                ) : (
                  <p className="text-sm text-gray-50">No sync data yet — runs daily at 6 AM</p>
                )}
                <div className="pt-2 border-t border-gray-10">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-70">Google Reviews</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-90">
                        {reviewsUnavailable ? "—" : reviews.count}
                      </span>
                      <button
                        onClick={handleSyncReviews}
                        disabled={reviews.loading}
                        className="text-xs text-primary hover:text-primary-light disabled:opacity-50"
                      >
                        {reviews.loading ? "Syncing..." : "Refresh"}
                      </button>
                    </div>
                  </div>
                  {reviewsUnavailable && (
                    <p className="mt-1 text-xs text-gray-50">Review count unavailable</p>
                  )}
                </div>
              </div>
            </DashboardSection>

            <DashboardSection title="Quick Actions">
              <div className="space-y-1">
                {[
                  {
                    label: "Add New Lead",
                    href: "/admin/leads",
                    icon: "M12 4v16m8-8H4",
                  },
                  {
                    label: "Write Blog Post",
                    href: "/admin/blog",
                    icon: "M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7",
                  },
                  {
                    label: "View Analytics",
                    href: "/admin/analytics",
                    icon: "M3 3v18h18M7 16l4-8 4 4 4-4",
                  },
                ].map((a) => (
                  <a
                    key={a.label}
                    href={a.href}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-70 hover:bg-gray-10 hover:text-gray-90 transition-colors"
                  >
                    <svg
                      className="w-4 h-4 text-primary"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d={a.icon} />
                    </svg>
                    {a.label}
                  </a>
                ))}
              </div>
            </DashboardSection>
          </div>
    </div>
  );
}
