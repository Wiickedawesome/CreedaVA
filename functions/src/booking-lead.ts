/**
 * Pure mapping from a `bookings/{id}` document to the `leads` document that
 * mirrors it, so the mapping can be unit-tested without Firestore.
 */

export interface BookingSource {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  service?: string;
  date?: string;
  time?: string;
  notes?: string;
  source?: string;
}

export function buildLeadFromBooking(bookingId: string, booking: BookingSource) {
  const notes = [
    booking.service ? `Service: ${booking.service}` : "",
    booking.date ? `Date: ${booking.date}${booking.time ? ` ${booking.time}` : ""}` : "",
    booking.notes ? `Notes: ${booking.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    name: booking.name || booking.email || "",
    email: booking.email || "",
    phone: booking.phone || "",
    company: booking.company || "",
    source: booking.source || "booking-form",
    status: "new",
    value: 0,
    notes,
    tags: ["booking-form"],
    bookingId,
  };
}
