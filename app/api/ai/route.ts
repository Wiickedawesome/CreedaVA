import { NextRequest, NextResponse } from "next/server";
import {
  FunctionCallingMode,
  type Content,
  type GenerationConfig,
  type Part,
} from "firebase/ai";
import { firebaseAIModel } from "@/lib/firebase/ai-server";
import {
  MAX_CONVERSATION_PARTS,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
  MAX_USER_CONTENT_LENGTH,
} from "@/lib/constants/ai";
import { ALL_TOOLS } from "@/lib/firebase/ai-tools";
import { getAdminUidFromSession } from "@/lib/firebase/admin-session";
import { checkRateLimit, checkGroundedSearchLimit } from "./rate-limit";

// Measured 2026-12-12: gemini-3.8-flash is the newest text model that answers
// the admin prompts cleanly; it spends output tokens on thinking unless the
// budget is zeroed.
const MODEL = "gemini-3.8-flash";
const THINKING_OFF = { thinkingConfig: { thinkingBudget: 0 } } as GenerationConfig;

export async function POST(req: NextRequest) {
  const uid = await getAdminUidFromSession();
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, remaining } = await checkRateLimit(uid);
  if (!allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again next hour." },
      { status: 429, headers: { "X-RateLimit-Remaining": "0" } },
    );
  }

  let body: {
    type: "generate" | "stream" | "grounded" | "chat" | "chat-stream";
    userContent?: string;
    systemInstruction?: string;
    contents?: Content[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { type, userContent, systemInstruction, contents } = body;
  if (userContent && userContent.length > MAX_USER_CONTENT_LENGTH) {
    return NextResponse.json({ error: `Input too long (max ${MAX_USER_CONTENT_LENGTH} characters)` }, { status: 400 });
  }
  if (systemInstruction && systemInstruction.length > MAX_SYSTEM_INSTRUCTION_LENGTH) {
    return NextResponse.json({ error: "System instruction too long" }, { status: 400 });
  }
  if (contents) {
    const parts = contents.reduce((sum, item) => sum + (Array.isArray(item.parts) ? item.parts.length : 0), 0);
    if (parts > MAX_CONVERSATION_PARTS) {
      return NextResponse.json({ error: "Conversation history too large" }, { status: 400 });
    }
  }

  try {
    const model = await firebaseAIModel(MODEL, {
      generationConfig: THINKING_OFF,
    });

    if (type === "generate") {
      const result = await model.generateContent(
        systemInstruction
          ? { systemInstruction, contents: [{ role: "user", parts: [{ type: "text", text: userContent ?? "" }] }] }
          : userContent ?? "",
      );
      return NextResponse.json({ text: result.response.text() }, { headers: { "X-RateLimit-Remaining": String(remaining) } });
    }

    if (type === "stream") {
      const result = await model.generateContentStream(
        systemInstruction
          ? { systemInstruction, contents: [{ role: "user", parts: [{ type: "text", text: userContent ?? "" }] }] }
          : userContent ?? "",
      );
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          for await (const chunk of result.stream) {
            const text = chunk.text();
            if (text) controller.enqueue(encoder.encode(text));
          }
          controller.close();
        },
      });
      return new Response(readable, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }

    if (type === "grounded") {
      const groundedLimit = await checkGroundedSearchLimit(uid);
      if (!groundedLimit.allowed) {
        return NextResponse.json({ error: "Daily grounded search limit reached. Try again tomorrow." }, { status: 429 });
      }
      const grounded = await firebaseAIModel(MODEL, {
        generationConfig: THINKING_OFF,
        tools: [{ googleSearch: {} }],
      });
      const result = await grounded.generateContent(
        systemInstruction
          ? { systemInstruction, contents: [{ role: "user", parts: [{ type: "text", text: userContent ?? "" }] }] }
          : userContent ?? "",
      );
      const chunks = result.response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .filter((chunk) => chunk.web?.uri)
        .map((chunk) => ({ title: chunk.web?.title || "Source", url: chunk.web!.uri! }));
      return NextResponse.json({ text: result.response.text(), sources });
    }

    if (type === "chat" || type === "chat-stream") {
      if (!systemInstruction || !Array.isArray(contents)) {
        return NextResponse.json({ error: "chat type requires systemInstruction and contents" }, { status: 400 });
      }
      const chatModel = await firebaseAIModel(MODEL, {
        generationConfig: THINKING_OFF,
        tools: [ALL_TOOLS as never],
        toolConfig: { functionCallingConfig: { mode: FunctionCallingMode.AUTO } },
      });
      if (type === "chat") {
        const result = await chatModel.generateContent({ systemInstruction, contents });
        const parts: Part[] = result.response.candidates?.[0]?.content?.parts ?? [];
        return NextResponse.json({ parts, text: result.response.text() });
      }

      const result = await chatModel.generateContentStream({ systemInstruction, contents });
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          const send = (payload: unknown) =>
            controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
          const functionParts: Part[] = [];
          let text = "";
          try {
            for await (const chunk of result.stream) {
              const parts = chunk.candidates?.[0]?.content?.parts ?? [];
              for (const part of parts) {
                if (part.type === "text" && part.text) {
                  text += part.text;
                  send({ type: "text", text: part.text });
                } else {
                  functionParts.push(part);
                }
              }
            }
            send({ type: "done", parts: functionParts, text });
          } catch (error) {
            send({ type: "error", error: error instanceof Error ? error.message : "AI stream failed" });
          } finally {
            controller.close();
          }
        },
      });
      return new Response(readable, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Unknown type" }, { status: 400 });
  } catch (error) {
    console.error("[/api/ai] Firebase AI request failed:", error);
    return NextResponse.json({ error: "AI generation failed. Please try again." }, { status: 500 });
  }
}
