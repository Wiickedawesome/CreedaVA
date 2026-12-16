import { type NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { sendGa4ServerEvent } from "@/lib/server/ga4";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_LEN = { name: 200, email: 254, phone: 50, company: 200, message: 5000 };

// Best-effort abuse protection: 5 submissions per 10 minutes per client.
// See lib/utils/rate-limit.ts for the honest limits of in-process state.
const limiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 });

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function POST(req: NextRequest) {
  try {
    if (process.env.NODE_ENV === "production" && limiter.isLimited(req)) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limiter.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const { firstName, lastName, email, phone, company, message, source } = body;
    // Set by the browser when gtag loaded (GA4 client id from the `_ga` cookie).
    // Its presence means the browser fires `form_submission` itself, so the
    // server-side hit below must not fire as well.
    const ga4ClientId = typeof body.ga4ClientId === "string" ? body.ga4ClientId.slice(0, 64) : "";

    const name = str(`${firstName ?? ""} ${lastName ?? ""}`, MAX_LEN.name);
    const cleanEmail = str(email, MAX_LEN.email).toLowerCase();

    if (!name || !cleanEmail || !str(message, MAX_LEN.message)) {
      return NextResponse.json(
        { error: "Name, email, and message are required" },
        { status: 400 },
      );
    }

    if (!EMAIL_RE.test(cleanEmail)) {
      return NextResponse.json(
        { error: "Invalid email format" },
        { status: 400 },
      );
    }

    // Write to leads — onNewLead trigger fires automatically and sends
    // the admin notification email (see functions/src/triggers.ts).
    const leadRef = await adminDb.collection("leads").add({
      name,
      email: cleanEmail,
      phone: str(phone, MAX_LEN.phone),
      company: str(company, MAX_LEN.company),
      source: typeof source === "string" ? source.slice(0, 50) : "contact-page",
      status: "new",
      value: 0,
      notes: str(message, MAX_LEN.message),
      tags: ["contact-form"],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Server-side fallback only, for visitors whose browser blocks the gtag hit
    // (see lib/server/ga4.ts). With gtag alive the browser sends the event with
    // the real GA4 client id; sending both counted one lead as two.
    if (!ga4ClientId) {
      await sendGa4ServerEvent("form_submission", {
        formName: "contact",
        source: typeof source === "string" ? source.slice(0, 50) : "contact-page",
        lead_id: leadRef.id,
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[/api/contact] error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
