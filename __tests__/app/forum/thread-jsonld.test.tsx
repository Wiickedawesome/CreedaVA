import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ForumThreadRow } from "@/lib/types/forum";

/**
 * `forumPostingJsonLd` existed and was tested, but nothing called it — every
 * thread page shipped with no structured data at all. Testing the generator
 * alone cannot catch that, so these tests call the page itself.
 */

const mockLoadForumThread = vi.fn();
vi.mock("@/lib/firebase/forum-server", () => ({
  loadForumThread: (id: string) => mockLoadForumThread(id),
  forumServerNow: () => Date.parse("2025-03-01T12:00:00.000Z"),
}));

vi.mock("@/lib/firebase-admin", () => ({
  adminDb: { collection: () => ({ select: () => ({}) }) },
  canUseAdminDb: false,
}));

// The page's own content component initialises the browser Firebase SDK, which
// needs a real API key. Only the schema emission is under test here.
vi.mock("@/app/(marketing)/forum/[id]/thread-content", () => ({
  default: () => null,
}));

import ForumThreadPage from "@/app/(marketing)/forum/[id]/page";

interface ElementLike {
  props?: {
    dangerouslySetInnerHTML?: { __html?: string };
    children?: unknown;
  };
}

/** Walk a React element tree without rendering it, collecting inline JSON-LD. */
function collectJsonLd(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) collectJsonLd(child, found);
    return found;
  }
  if (typeof node !== "object" || node === null) return found;

  const { props } = node as ElementLike;
  const html = props?.dangerouslySetInnerHTML?.__html;
  if (typeof html === "string") found.push(html);
  if (props?.children !== undefined) collectJsonLd(props.children, found);

  return found;
}

function thread(overrides: Partial<ForumThreadRow> = {}): ForumThreadRow {
  return {
    id: "thread-1",
    title: "Best VA tools",
    author: "Jane",
    authorId: "uid-1",
    authorEmail: "jane@example.com",
    content: "What are your favourite tools for virtual assistance?",
    status: "open",
    replies: 5,
    likes: 2,
    likedBy: [],
    tags: [],
    createdAt: "2025-03-01T10:00:00.000Z",
    ...overrides,
  };
}

async function renderPage(loaded: ForumThreadRow | null) {
  mockLoadForumThread.mockResolvedValue(loaded);
  const tree = await ForumThreadPage({
    params: Promise.resolve({ id: "thread-1" }),
  });
  return collectJsonLd(tree).map((html) => JSON.parse(html));
}

describe("forum thread page structured data", () => {
  beforeEach(() => {
    mockLoadForumThread.mockReset();
  });

  it("publishes a DiscussionForumPosting for the loaded thread", async () => {
    const [schema] = await renderPage(thread());

    expect(schema["@type"]).toBe("DiscussionForumPosting");
    expect(schema.headline).toBe("Best VA tools");
    expect(schema.url).toBe("https://creedava.com/forum/thread-1");
    expect(schema.author).toEqual({ "@type": "Person", name: "Jane" });
    expect(schema.interactionStatistic.userInteractionCount).toBe(5);
  });

  it("carries the thread's own creation date", async () => {
    const [schema] = await renderPage(thread());

    expect(schema.datePublished).toBe("2025-03-01T10:00:00.000Z");
  });

  it("omits datePublished rather than inventing one", async () => {
    const [schema] = await renderPage(thread({ createdAt: undefined }));

    expect("datePublished" in schema).toBe(false);
  });

  it("emits no schema when the thread cannot be loaded", async () => {
    // A deleted thread, or a server without Firestore credentials. The page
    // still has to render, and it must not advertise a discussion that isn't
    // there.
    const schemas = await renderPage(null);

    expect(schemas).toEqual([]);
  });
});
