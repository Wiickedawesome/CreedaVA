import { describe, expect, it } from "vitest";
import { buildLeadFromBooking } from "../src/booking-lead";

describe("buildLeadFromBooking", () => {
  it("maps the booking fields into a new lead", () => {
    const lead = buildLeadFromBooking("abc123", {
      name: "Nyayiemi Polycap",
      email: "polycarpnyayiemi@gmail.com",
      phone: "254727459375",
      company: "Acme",
      service: "General Consultation",
      date: "2026-12-30",
      time: "07:00",
      notes: "First call",
      source: "join-page",
    });

    expect(lead).toEqual({
      name: "Nyayiemi Polycap",
      email: "polycarpnyayiemi@gmail.com",
      phone: "254727459375",
      company: "Acme",
      source: "join-page",
      status: "new",
      value: 0,
      notes: "Service: General Consultation\nDate: 2026-12-30 07:00\nNotes: First call",
      tags: ["booking-form"],
      bookingId: "abc123",
    });
  });

  it("falls back to the email when the name is missing and to a default source", () => {
    const lead = buildLeadFromBooking("id1", { email: "a@b.co" });

    expect(lead.name).toBe("a@b.co");
    expect(lead.source).toBe("booking-form");
    expect(lead.notes).toBe("");
    expect(lead.phone).toBe("");
    expect(lead.company).toBe("");
  });

  it("omits the time from the notes when there is none", () => {
    const lead = buildLeadFromBooking("id2", {
      email: "a@b.co",
      date: "2026-12-30",
    });

    expect(lead.notes).toBe("Date: 2026-12-30");
  });
});
