import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { ForumThreadRow } from "@/lib/types/forum";

const mockFetchAll = vi.fn();
const mockFetchOne = vi.fn();

vi.mock("@/lib/firebase/firestore", () => ({
  fetchAll: (...args: unknown[]) => mockFetchAll(...args),
  fetchOne: (...args: unknown[]) => mockFetchOne(...args),
  update: vi.fn(),
  create: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  where: (...args: unknown[]) => args,
  orderBy: (...args: unknown[]) => args,
}));

vi.mock("@/lib/i18n", async () => {
  const en = (await import("@/lib/i18n/en")).default;
  return { useTranslation: () => ({ t: en, locale: "en" }) };
});

vi.mock("@/lib/firebase/translate", () => ({
  getTranslatedTitle: (item: { title: string }) => item.title,
  getTranslatedContent: (item: { content: string }) => item.content,
  translateThreadInBackground: vi.fn(),
  ensureThreadTranslated: async (item: unknown) => item,
  ensureReplyTranslated: async (item: unknown) => item,
  translateReplyInBackground: vi.fn(),
}));

vi.mock("@/lib/firebase/forum-auth", () => ({
  forumSignUp: vi.fn(),
  forumSignIn: vi.fn(),
  forumSignOut: vi.fn(),
  onForumAuthStateChanged: (cb: (user: null) => void) => {
    cb(null);
    return () => {};
  },
  getForumProfile: async () => null,
  updateForumProfile: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: Record<string, unknown>) => (
    <a {...props}>{children as React.ReactNode}</a>
  ),
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

import { ForumContent } from "@/app/(marketing)/forum/forum-content";
import ForumThreadContent from "@/app/(marketing)/forum/[id]/thread-content";

function thread(): ForumThreadRow {
  return {
    id: "thread-1",
    title: "Server-rendered thread",
    author: "Jane",
    authorId: "uid-1",
    authorEmail: "jane@example.com",
    content: "Some content",
    status: "open",
    replies: 0,
    likes: 0,
    likedBy: [],
    tags: [],
    createdAt: "2026-12-16T12:00:00.000Z",
  };
}

beforeEach(() => {
  mockFetchAll.mockReset();
  mockFetchOne.mockReset();
  mockFetchAll.mockRejectedValue(new Error("App Check 403"));
  mockFetchOne.mockRejectedValue(new Error("App Check 403"));
});

describe("forum keeps server-rendered content when a client refetch fails", () => {
  it("does not clear the thread list", async () => {
    render(
      <ForumContent initialThreads={[thread()]} initialNow={Date.now()} />,
    );

    await waitFor(() => expect(mockFetchAll).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText("Server-rendered thread")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/No posts yet/)).not.toBeInTheDocument();
  });

  it("does not replace the thread with not-found", async () => {
    render(
      <ForumThreadContent
        id="thread-1"
        initialThread={thread()}
        initialNow={Date.now()}
      />,
    );

    await waitFor(() => expect(mockFetchOne).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText("Server-rendered thread")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Post Not Found/)).not.toBeInTheDocument();
  });
});
