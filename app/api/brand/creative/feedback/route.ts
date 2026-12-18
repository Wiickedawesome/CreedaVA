/**
 * /api/brand/creative/feedback — the team's vote on a generated design.
 *
 * "approved" designs are shown to the art director as the level to match;
 * "rejected" designs are listed as approaches not to repeat. Both live in the
 * same Firestore memory the pipeline reads before every generation.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { isFormat } from "@/lib/brand/creative";
import { setDesignVerdict, type DesignVerdict } from "@/lib/brand/creative-memory";

export async function POST(request: NextRequest) {
  const uid = await getAdminUidFromSession();
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const formatValue = typeof body.format === "string" ? body.format : "";
  if (!isFormat(formatValue)) {
    return NextResponse.json({ error: "Pick a size" }, { status: 400 });
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id || id.length > 128 || id.includes("/")) {
    return NextResponse.json({ error: "Unknown design" }, { status: 400 });
  }

  const verdict = body.verdict;
  if (verdict !== "approved" && verdict !== "rejected") {
    return NextResponse.json({ error: "Vote approved or rejected" }, { status: 400 });
  }

  const saved = await setDesignVerdict(formatValue, id, verdict as DesignVerdict);
  if (!saved) {
    return NextResponse.json(
      { error: "Could not save the vote. Try again." },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true });
}
