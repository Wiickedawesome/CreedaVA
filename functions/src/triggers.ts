/**
 * Firestore Triggers — automatic sync between Firestore and Google services.
 *
 * These fire automatically when documents are created/updated in Firestore,
 * ensuring data flows both ways between the admin CRM and Google APIs.
 *
 * - New lead → notification email to admin
 * - New contact form → notification email + booking suggestion
 * - Email draft status "queued" → auto-send via SMTP
 * - Customer status change → update Google Sheets export
 */

import {
  onDocumentCreated,
  onDocumentUpdated,
} from "firebase-functions/v2/firestore";
import { db, getIntegrationConfig, getEmailTransport as getTransport } from "./admin";
import { CONFIG } from "./config";
import { resolveSenderAddress } from "./business-emails";
import { escapeHtml } from "./html";
import { buildLeadFromBooking } from "./booking-lead";

// ─── New Lead Notification ───────────────────────────
// Sends an email to admin when a new lead is captured

export const onNewLead = onDocumentCreated(
  // 256 MiB (the default) was too small: measured 258-261 MiB in use, so the
  // notification email was never sent.
  { document: "leads/{leadId}", region: "us-east4", memory: CONFIG.HEAVY_MEMORY },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    // A booking lead already notified the admin through the booking form's own
    // notification email, so do not send a second one.
    if (data.bookingId) return;

    try {
      const transport = await getTransport();
      if (!transport) return;

      await transport.sendMail({
        from: `"CreedaVA CRM" <${CONFIG.NOTIFICATION_SENDER}>`,
        to: CONFIG.ADMIN_RECIPIENT,
        subject: `🔔 New Lead: ${data.name || data.email || "Unknown"}`,
        html: `
          <div style="font-family: Roboto, sans-serif; max-width: 500px;">
            <div style="background: #005148; color: white; padding: 16px; border-radius: 8px 8px 0 0;">
              <h2 style="margin: 0; font-size: 16px;">New Lead Captured</h2>
            </div>
            <div style="padding: 16px; background: #f9fbff; border: 1px solid #e0e8f5; border-top: none; border-radius: 0 0 8px 8px;">
              <table style="width: 100%;">
                <tr><td style="padding: 6px; color: #666;">Name</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(String(data.name || "—"))}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Email</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(String(data.email || "—"))}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Phone</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(String(data.phone || "—"))}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Source</td><td style="padding: 6px;">${escapeHtml(String(data.source || "website"))}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Value</td><td style="padding: 6px;">$${escapeHtml(String(data.value?.toLocaleString() || "0"))}</td></tr>
                ${data.notes ? `<tr><td style="padding: 6px; color: #666;">Notes</td><td style="padding: 6px;">${escapeHtml(String(data.notes))}</td></tr>` : ""}
              </table>
              <div style="margin-top: 12px;">
                <a href="https://creedava.com/admin/leads" style="display: inline-block; background: #005148; color: white; padding: 8px 16px; border-radius: 6px; text-decoration: none; font-size: 14px;">View in CRM →</a>
              </div>
            </div>
          </div>
        `,
      });

      // Mark notification sent
      await event.data?.ref.update({ notificationSent: true });
      console.log(`Lead notification sent for ${event.params.leadId}`);
    } catch (err) {
      console.error("Lead notification failed:", err);
    }
  },
);

// ─── New Contact Form Submission ─────────────────────
// Sends admin notification + auto-reply to the contact

export const onNewContact = onDocumentCreated(
  { document: "contacts/{contactId}", region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    try {
      const transport = await getTransport();
      if (!transport) return;

      // 1) Notify admin
      await transport.sendMail({
        from: `"CreedaVA CRM" <${CONFIG.NOTIFICATION_SENDER}>`,
        to: CONFIG.ADMIN_RECIPIENT,
        subject: `📩 Contact Form: ${data.name || data.email}`,
        html: `
          <div style="font-family: Roboto, sans-serif; max-width: 500px;">
            <div style="background: #0B2135; color: white; padding: 16px; border-radius: 8px 8px 0 0;">
              <h2 style="margin: 0; font-size: 16px;">New Contact Form Submission</h2>
            </div>
            <div style="padding: 16px; background: #f9fbff; border: 1px solid #e0e8f5; border-radius: 0 0 8px 8px;">
              <p><strong>${escapeHtml(String(data.name || ""))}</strong> — ${escapeHtml(String(data.email || ""))}</p>
              ${data.phone ? `<p>Phone: ${escapeHtml(String(data.phone))}</p>` : ""}
              <p style="white-space: pre-line; background: white; padding: 12px; border-radius: 6px; border: 1px solid #eee;">${escapeHtml(String(data.message || data.notes || "No message"))}</p>
              <a href="https://creedava.com/admin/contacts" style="display: inline-block; margin-top: 8px; background: #0B2135; color: white; padding: 8px 16px; border-radius: 6px; text-decoration: none; font-size: 14px;">View in CRM →</a>
            </div>
          </div>
        `,
      });

      // 2) Auto-reply to the person who submitted
      if (data.email) {
        await transport.sendMail({
          from: `"CreedaVA" <${CONFIG.NOTIFICATION_SENDER}>`,
          to: data.email,
          subject: "Thank you for contacting CreedaVA!",
          html: `
            <div style="font-family: Roboto, sans-serif; max-width: 500px;">
              <div style="background: #005148; color: white; padding: 20px; border-radius: 8px 8px 0 0;">
                <h1 style="margin: 0; font-size: 20px;">Thank You, ${escapeHtml(String(data.name || "there"))}!</h1>
              </div>
              <div style="padding: 20px; background: #f9fbff; border: 1px solid #e0e8f5; border-radius: 0 0 8px 8px;">
                <p>We&apos;ve received your message and will get back to you within 24 hours.</p>
                <p>In the meantime, feel free to explore our <a href="https://creedava.com/services" style="color: #005148;">services</a> or <a href="https://creedava.com/pricing" style="color: #005148;">pricing</a>.</p>
                <p style="color: #666; margin-top: 16px;">Best regards,<br><strong>The CreedaVA Team</strong></p>
              </div>
            </div>
          `,
        });
      }

      await event.data?.ref.update({ notificationSent: true, autoReplied: !!data.email });
      console.log(`Contact notification + auto-reply for ${event.params.contactId}`);
    } catch (err) {
      console.error("Contact notification failed:", err);
    }
  },
);

// ─── Email Auto-Send on "queued" Status ──────────────
// When an email draft is updated to status "queued", auto-send it

/**
 * Deliver one queued email document and record the outcome on that same
 * document.
 *
 * Shared by the create and update triggers below. They exist as two triggers
 * because a Firestore `create` produces no `before` snapshot, so an
 * `onDocumentUpdated` listener can never see it — the booking form writes its
 * notification with `status: "queued"` already set, which meant every booking
 * notification since 2026-02-25 was silently never sent.
 */
async function deliverQueuedEmail(
  ref: FirebaseFirestore.DocumentReference,
  email: { recipientEmail?: string; subject?: string; body?: string; senderEmail?: string },
  label: string,
): Promise<void> {
  if (!email.recipientEmail || !email.subject || !email.body) return;

  try {
    const transport = await getTransport();
    if (!transport) {
      await ref.update({ status: "draft", sendError: "Email SMTP not configured" });
      return;
    }

    // `senderEmail` is optional on the document; the resolver rejects any
    // address the account cannot legitimately send as, so an unset or
    // unauthorised value falls back to the shared notification identity
    // instead of the authenticated personal account.
    const emailConfig = await getIntegrationConfig("email");
    const fromEmail = resolveSenderAddress(
      email.senderEmail ?? CONFIG.NOTIFICATION_SENDER,
      emailConfig?.config,
    );

    const result = await transport.sendMail({
      from: `"CreedaVA" <${fromEmail}>`,
      to: email.recipientEmail,
      subject: email.subject,
      html: email.body,
    });

    await ref.update({ status: "sent", sentAt: new Date(), messageId: result.messageId });

    await db.collection("email-log").add({
      to: email.recipientEmail,
      subject: email.subject,
      status: "sent",
      messageId: result.messageId,
      sentAt: new Date(),
      source: "auto-send-trigger",
    });

    console.log(`Email ${label} auto-sent to ${email.recipientEmail}`);
  } catch (err) {
    console.error("Email auto-send failed:", err);
    await ref.update({
      status: "failed",
      sendError: err instanceof Error ? err.message : "Unknown error",
    });
  }
}

/** An email document saved already `queued` — the booking-form path. */
export const onEmailCreatedQueued = onDocumentCreated(
  { document: "emails/{emailId}", region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (event) => {
    const created = event.data?.data();
    if (created?.status !== "queued") return;
    await deliverQueuedEmail(event.data!.ref, created, event.params.emailId);
  },
);

/** An existing draft flipped to `queued` — the admin-compose path. */
export const onEmailQueued = onDocumentUpdated(
  { document: "emails/{emailId}", region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;

    // Only fire when status changes to "queued"
    if (before.status === after.status || after.status !== "queued") return;

    await deliverQueuedEmail(event.data!.after.ref, after, event.params.emailId);
  },
);

// ─── Booking → Lead ──────────────────────────────────
// A booking is the same intake form as a lead, plus a slot on the calendar,
// so every booking also lands in `leads`. A trigger covers every path — the
// website form, the form webhook and manual CRM entries — not just /api/booking.

export const onBookingCreated = onDocumentCreated(
  { document: "bookings/{bookingId}", region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (event) => {
    const booking = event.data?.data();
    if (!booking || !booking.email) return;

    try {
      // Deterministic id: a retried delivery rewrites the same lead instead of
      // creating a second one.
      await db
        .collection("leads")
        .doc(`booking-${event.params.bookingId}`)
        .set({
          ...buildLeadFromBooking(event.params.bookingId, booking),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      console.log(`Lead created from booking ${event.params.bookingId}`);
    } catch (err) {
      console.error("Booking → lead sync failed:", err);
    }
  },
);

// ─── Booking Confirmation Email ──────────────────────
// Auto-send a confirmation email when a booking is confirmed

export const onBookingConfirmed = onDocumentUpdated(
  { document: "bookings/{bookingId}", region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;

    // Only fire when status changes TO "confirmed"
    if (before.status === after.status || after.status !== "confirmed") return;
    if (!after.email) return;

    try {
      const transport = await getTransport();
      if (!transport) return;

      const dateStr = after.date
        ? new Date(after.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
        : "TBD";
      const calendarLink =
        typeof after.googleCalendarLink === "string" && /^https?:\/\//i.test(after.googleCalendarLink)
          ? after.googleCalendarLink
          : null;

      await transport.sendMail({
        from: `"CreedaVA" <${CONFIG.NOTIFICATION_SENDER}>`,
        to: after.email,
        replyTo: CONFIG.NOTIFICATION_SENDER,
        subject: `Booking Confirmed — ${after.service} on ${dateStr}`,
        html: `
          <div style="font-family: Roboto, sans-serif; max-width: 500px;">
            <div style="background: #005148; color: white; padding: 20px; border-radius: 8px 8px 0 0;">
              <h1 style="margin: 0; font-size: 20px;">Booking Confirmed ✓</h1>
            </div>
            <div style="padding: 20px; background: #f9fbff; border: 1px solid #e0e8f5; border-radius: 0 0 8px 8px;">
              <p>Hi ${escapeHtml(String(after.name || ""))},</p>
              <p>Your booking has been confirmed:</p>
              <table style="width: 100%; margin: 12px 0;">
                <tr><td style="padding: 6px; color: #666;">Service</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(String(after.service || ""))}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Date</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(dateStr)}</td></tr>
                <tr><td style="padding: 6px; color: #666;">Time</td><td style="padding: 6px; font-weight: bold;">${escapeHtml(String(after.time || "TBD"))}</td></tr>
              </table>
              ${calendarLink ? `<p><a href="${escapeHtml(calendarLink)}" style="color: #005148;">View in Google Calendar →</a></p>` : ""}
              <p style="margin-top: 16px; color: #666;">If you need to reschedule, reply to this email or contact us.</p>
              <p style="color: #666;">Best regards,<br><strong>The CreedaVA Team</strong></p>
            </div>
          </div>
        `,
      });

      await event.data?.after?.ref.update({ confirmationEmailSent: true });
      console.log(`Booking confirmation email sent for ${event.params.bookingId}`);
    } catch (err) {
      console.error("Booking confirmation email failed:", err);
    }
  },
);
