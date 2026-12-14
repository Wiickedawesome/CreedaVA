/**
 * Satisfaction Survey — Public-facing Cloud Function for customers to submit
 * satisfaction ratings via a unique survey link.
 *
 * Flow:
 * 1. Admin sends survey email → generates token in satisfaction-tokens collection
 * 2. Customer clicks link → public page loads token data from Firestore
 * 3. Customer submits rating → calls this Cloud Function
 * 4. Function validates token, updates customer satisfaction, marks token as used
 */

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { db } from "./admin";
import { CONFIG } from "./config";

interface SubmitSatisfactionRequest {
  token: string;
  ratings: Record<string, number>;
  comment?: string;
}

export const submitSatisfaction = onCall(
  { region: "us-east4", memory: CONFIG.DEFAULT_MEMORY },
  async (request) => {
    // No auth check — this is a public endpoint for customers
    const { token, ratings, comment } = request.data as SubmitSatisfactionRequest;

    if (!token || typeof token !== "string") {
      throw new HttpsError("invalid-argument", "Missing survey token");
    }
    if (!ratings || typeof ratings !== "object" || Object.keys(ratings).length === 0) {
      throw new HttpsError("invalid-argument", "Ratings are required");
    }

    // Validate each rating value is 1-5
    for (const [key, val] of Object.entries(ratings)) {
      if (typeof val !== "number" || val < 1 || val > 5) {
        throw new HttpsError("invalid-argument", `Rating for "${key}" must be between 1 and 5`);
      }
    }

    // Compute average rating across all questions
    const ratingValues = Object.values(ratings);
    const avgRating = Math.round((ratingValues.reduce((a, b) => a + b, 0) / ratingValues.length) * 10) / 10;

    // Consume the token and update the customer atomically so two concurrent
    // submissions cannot both pass the used/expiry checks.
    const tokenRef = db.collection("satisfaction-tokens").doc(token);
    await db.runTransaction(async (tx) => {
      const tokenDoc = await tx.get(tokenRef);
      if (!tokenDoc.exists) {
        throw new HttpsError("not-found", "Invalid or expired survey link");
      }

      const tokenData = tokenDoc.data()!;
      if (tokenData.used) {
        throw new HttpsError("already-exists", "This survey has already been submitted");
      }
      if (tokenData.expiresAt && new Date(tokenData.expiresAt) < new Date()) {
        throw new HttpsError("deadline-exceeded", "This survey link has expired");
      }

      const now = new Date();
      tx.update(tokenRef, {
        used: true,
        ratings,
        rating: avgRating, // backward-compatible average
        comment: comment?.trim() || "",
        submittedAt: now.toISOString(),
      });

      if (tokenData.customerId) {
        tx.update(db.collection("customers").doc(tokenData.customerId), {
          satisfaction: avgRating,
          updatedAt: now,
        });
      }
    });

    return {
      success: true,
      message: "Thank you for your feedback!",
    };
  },
);
