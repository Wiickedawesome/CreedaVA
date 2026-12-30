import { NextResponse } from "next/server";

export async function POST(): Promise<Response> {
  return NextResponse.json(
    { error: "Semantic retrieval unavailable" },
    { status: 503 },
  );
}
