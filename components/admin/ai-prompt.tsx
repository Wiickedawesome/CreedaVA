"use client";

import React, { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Modal, useToast } from "@/components/admin";
import { Button } from "@/components/ui";
import { lazyGenerateText, lazySendMessage, lazyGetCurrentMessages, lazyLogActionToMemory, lazyGetConversationHistory, lazySwitchConversation, lazyNewConversation, lazyRenameConversation, lazyDeleteConversation, lazyConfirmAction, lazyRejectAction } from "@/lib/firebase/ai-lazy";
import { buildTrainedPrompt, getPageContext } from "@/lib/utils/ai-system-prompt";
import { buildSectionPreview } from "@/lib/utils/ai-preview";
import { CREEDA_AI_NAME, describeAdminArea } from "@/lib/constants/ai-brand";
import { useAuth } from "@/lib/firebase/auth-context";
import { subscribeDoc } from "@/lib/firebase/firestore";
import { Markdown } from "@/components/admin/markdown";
import type { AIMessage, AIConversation, KnowledgeCitation } from "@/lib/types/ai";
import type { ToolExecutionResult, PendingAction } from "@/lib/firebase/ai-tool-executor";
import type { PromptInput } from "@/lib/firebase/ai";

// ─── Types ───────────────────────────────────────────

/**
 * Request statuses after which a background run is done.
 * Mirrors TERMINAL_REQUEST_STATUSES in functions/src/seo-run-requests.ts.
 */
const TERMINAL_BACKGROUND_STATUSES = new Set([
  "completed",
  "partial",
  "skipped",
  "error",
  "locked",
  "disabled",
]);

export interface AIPromptConfig {
  /** Section name shown in dialog header (e.g. "Blog AI", "SEO AI") */
  section: string;
  /** Short description of what AI can do for this section */
  description: string;
  /** Placeholder text for the prompt textarea */
  placeholder?: string;
  /** Max character limit for prompt input */
  maxChars?: number;
  /** Contextual data passed to AI (serialized string) */
  dataContext?: string;
  /**
   * Build the full prompt from user input + data context.
   * If not provided, uses a default that includes the section context.
   */
  buildPrompt?: (input: string, dataContext: string) => PromptInput;
  /**
   * Custom handler for the result. If provided, called instead of showing
   * the generic result view. Use for structured results (blog posts, etc.).
   */
  onResult?: (result: string) => void;
  /**
   * If true, result can be previewed as a "page" in new tab.
   */
  previewable?: boolean;
  /**
   * Label for the preview button (default: "Preview Page").
   */
  previewLabel?: string;
  /**
   * Chat-mode only. When set and the conversation is empty on first open,
   * auto-fires this prompt for a proactive opening
   * analysis. Fires only once per dialog open (tracked via ref).
   */
  proactiveQuery?: string;
}

export interface AIPromptButtonProps extends AIPromptConfig {
  /** Override the button content (default: AI icon) */
  children?: ReactNode;
  /** Additional CSS class for the trigger button */
  className?: string;
  /** Size variant */
  size?: "sm" | "md";
}

// ─── AI Prompt Button (trigger) ──────────────────────

export function AIPromptButton({
  children,
  className = "",
  size = "md",
  ...config
}: AIPromptButtonProps) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const areaLabel = describeAdminArea(pathname ?? "");

  return (
    <span>
      <button
        onClick={() => setOpen(true)}
        className={`group relative inline-flex items-center justify-center rounded-xl border transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer ai-prompt-btn ${
          size === "sm" ? "h-9 w-9" : "h-10 w-10"
        } ${className}`}
        title={`Ask ${CREEDA_AI_NAME}${areaLabel ? ` about ${areaLabel}` : ""}`}
        aria-label={`Ask ${CREEDA_AI_NAME}`}
      >
        {children || (
          <svg
            className={`${size === "sm" ? "w-4 h-4" : "w-5 h-5"} transition-transform group-hover:scale-110`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2a4 4 0 014 4v1h2a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2h2V6a4 4 0 014-4z" />
            <circle cx="9" cy="14" r="1.5" />
            <circle cx="15" cy="14" r="1.5" />
            <path d="M9 18h6" />
          </svg>
        )}
        {/* Specialist pulse indicator */}
        <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 color-dot" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full color-dot" />
        </span>
      </button>

      {open && (
        <AIPromptDialog
          {...config}
          open={open}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}

// ─── AI Prompt Dialog ────────────────────────────────

const TOUR_STEPS = [
  {
    title: "One Assistant, Every Page",
    body: "Creeda AI is the same assistant everywhere. It adapts to the page you are on — SEO, content, sales, email, and more.",
  },
  {
    title: "Persistent Memory",
    body: "I remember everything across pages and sessions. Your context builds over time — no need to repeat yourself.",
  },
  {
    title: "Proactive Analysis",
    body: "On key pages I auto-analyze your data the moment you open me. No prompt needed — I start working immediately.",
  },
  {
    title: "Save Note",
    body: "Any insight I generate can be saved to AI Tasks with one click using the bookmark icon below each response.",
  },
  {
    title: "Just Ask",
    body: "I carry the context of the page you are on, so ask in plain language — no mode switching needed.",
  },
];

/** Concrete starting points shown in the chat empty state, per admin area. */
const PAGE_CAPABILITIES: { match: string; items: string[] }[] = [
  {
    match: "/admin/blog",
    items: [
      "Draft, outline, or rewrite a post",
      "Suggest a cover image, tags, and SEO metadata",
      "Check an article for gaps before publishing",
    ],
  },
  {
    match: "/admin/leads",
    items: [
      "Find and summarize leads in this pipeline",
      "Draft a follow-up that matches their history",
      "Explain why a lead has gone quiet",
    ],
  },
  {
    match: "/admin/customers",
    items: [
      "Summarize an account's health and history",
      "Draft a check-in or renewal nudge",
      "Spot customers at risk of churning",
    ],
  },
  {
    match: "/admin/emails",
    items: [
      "Draft or tighten a campaign",
      "Write a subject line that fits the audience",
      "Summarize how a send performed",
    ],
  },
  {
    match: "/admin/keywords",
    items: [
      "Suggest keywords and topic clusters",
      "Review a page against a target keyword",
      "Explain a ranking or traffic change",
    ],
  },
  {
    match: "/admin/landing-pages",
    items: [
      "Write a page from a short brief",
      "Critique the offer, headline, and CTA",
      "Compare two variants",
    ],
  },
  {
    match: "/admin/forum",
    items: [
      "Summarize an active thread",
      "Draft a reply in Creeda's voice",
      "Find questions still waiting on an answer",
    ],
  },
  {
    match: "/admin/tasks",
    items: [
      "Prioritize today's work",
      "Summarize what is overdue and why",
      "Turn a note into a task",
    ],
  },
];

const DEFAULT_CAPABILITIES = [
  "Ask about the data on this page",
  "Run a tool: email, CRM, blog, SEO, and more",
  "Get an answer with the page or post it came from cited",
];

function capabilitiesForPath(pathname: string): string[] {
  return (
    PAGE_CAPABILITIES.find(({ match }) => pathname.startsWith(match))?.items ??
    DEFAULT_CAPABILITIES
  );
}

function formatConversationDate(value: unknown): string {
  if (!value) return "";

  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === "string") {
    date = new Date(value);
  } else if (typeof value === "object" && "toDate" in value) {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === "object" && "seconds" in value) {
    date = new Date((value as { seconds: number }).seconds * 1000);
  }

  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString();
}

interface AIPromptDialogProps extends AIPromptConfig {
  open: boolean;
  onClose: () => void;
}

function AIPromptDialog({
  open,
  onClose,
  section,
  description,
  placeholder,
  maxChars = 5000,
  dataContext = "",
  buildPrompt,
  onResult,
  previewable = false,
  previewLabel = "Preview Page",
  proactiveQuery = "",
}: AIPromptDialogProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const proactiveFired = useRef(false);
  const pathname = usePathname();
  const areaLabel = describeAdminArea(pathname ?? "");

  // Action mode = one-shot structured generation; Chat mode = persistent memory
  const isActionMode = !!(onResult || buildPrompt);

  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [autoContextLoaded, setAutoContextLoaded] = useState(false);
  const [enrichedDataContext, setEnrichedDataContext] = useState(dataContext);

  // Action mode state (one-shot result)
  const [result, setResult] = useState("");
  const [showResult, setShowResult] = useState(false);

  // Chat mode state (persistent memory)
  const [chatMessages, setChatMessages] = useState<{ role: "user" | "assistant"; content: string; toolsUsed?: ToolExecutionResult[]; sources?: KnowledgeCitation[] }[]>([]);
  const [chatLoaded, setChatLoaded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [pastConversations, setPastConversations] = useState<AIConversation[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Onboarding tour state
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState(0);

  // Offline prompt queue
  const [, setOfflineQueue] = useState<string[]>([]);

  // Tool calling state
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([]);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null);

  // Background runs started by the assistant (SEO agent). The trigger posts the
  // result into the conversation; this list only drives live status.
  const [backgroundRuns, setBackgroundRuns] = useState<
    { requestId: string; label: string }[]
  >([]);

  /** Reload the active conversation from Firestore. */
  const refreshChatMessages = useCallback(async () => {
    if (!user?.uid) return;
    try {
      const result = await lazyGetCurrentMessages(user.uid);
      setActiveConvoId(result.conversationId);
      setChatMessages(
        result.messages.map((m: AIMessage) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
          sources: m.sources,
        })),
      );
    } catch (err) {
      console.warn("[AI Prompt] Chat refresh failed:", err);
    }
  }, [user]);

  const pageCapabilities = useMemo(
    () => capabilitiesForPath(pathname ?? ""),
    [pathname],
  );

  const filteredConversations = useMemo(() => {
    const query = historyQuery.trim().toLowerCase();
    if (!query) return pastConversations;

    return pastConversations.filter(
      (convo) =>
        convo.title.toLowerCase().includes(query) ||
        convo.messages?.some((message) =>
          message.content.toLowerCase().includes(query),
        ),
    );
  }, [historyQuery, pastConversations]);

  // Auto-focus textarea on open
  useEffect(() => {
    if (open && textareaRef.current) {
      setTimeout(() => textareaRef.current?.focus(), 100);
    }
  }, [open]);

  // Auto-load page-aware Firestore context when dialog opens
  useEffect(() => {
    if (!open || autoContextLoaded || dataContext) return;

    let cancelled = false;
    (async () => {
      try {
        const { loadPageAwareContext } = await import("@/lib/utils/ai-page-context");
        const ctx = await loadPageAwareContext(pathname);
        if (!cancelled) {
          setEnrichedDataContext(ctx.dataContext);
          setAutoContextLoaded(true);
        }
      } catch (err) {
        console.warn("[AI Prompt] Auto-context loading failed:", err);
      }
    })();

    return () => { cancelled = true; };
  }, [open, autoContextLoaded, dataContext, pathname]);

  // Chat mode: Load conversation history from unified core
  useEffect(() => {
    if (!open || isActionMode || chatLoaded || !user?.uid) return;
    let cancelled = false;
    (async () => {
      try {
        const result = await lazyGetCurrentMessages(user.uid);
        if (!cancelled) {
          setActiveConvoId(result.conversationId);
          if (result.messages.length > 0) {
            setChatMessages(
              result.messages.map((m: AIMessage) => ({
                role: m.role as "user" | "assistant",
                content: m.content,
                sources: m.sources,
              }))
            );
          }
        }
      } catch (err) {
        console.warn("[AI Prompt] Chat history loading failed:", err);
      } finally {
        if (!cancelled) setChatLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [open, isActionMode, chatLoaded, user?.uid]);

  // Chat mode: Scroll to bottom on new messages and during streaming
  const lastChatContent = chatMessages[chatMessages.length - 1]?.content;
  useEffect(() => {
    if (!isActionMode && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages.length, lastChatContent, isActionMode]);

  // Background runs: watch the request doc, announce the result, reload history.
  const pendingRequestIds = backgroundRuns.map((run) => run.requestId).join(",");
  useEffect(() => {
    if (!open || !user?.uid || !pendingRequestIds) return;

    const unsubscribe = backgroundRuns.map((run) =>
      subscribeDoc<{ status: string }>("agent-run-requests", run.requestId, (data) => {
        if (!data || !TERMINAL_BACKGROUND_STATUSES.has(data.status)) return;
        setBackgroundRuns((prev) =>
          prev.some((item) => item.requestId === run.requestId)
            ? prev.filter((item) => item.requestId !== run.requestId)
            : prev,
        );
        toast(
          `${run.label} finished — the result is in this conversation`,
          data.status === "completed" ? "success" : "info",
        );
        void refreshChatMessages();
      }),
    );

    return () => unsubscribe.forEach((stop) => stop());
  }, [open, user?.uid, pendingRequestIds, backgroundRuns, toast, refreshChatMessages]);

  // Show onboarding tour on first open (chat mode only)
  useEffect(() => {
    if (!open || isActionMode) return;
    if (typeof window !== "undefined" && !localStorage.getItem("ai-onboarding-v1")) {
      const timeoutId = setTimeout(() => {
        setShowOnboarding(true);
        setOnboardingStep(0);
      }, 0);

      return () => clearTimeout(timeoutId);
    }
  }, [open, isActionMode]);

  // Drain offline queue when connection restores
  useEffect(() => {
    function handleOnline() {
      setOfflineQueue((q) => {
        if (q.length > 0) {
          setPrompt(q[0]);
          toast("You're back online — queued prompt ready to send", "info");
          return q.slice(1);
        }
        return q;
      });
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [toast]);

  // Chat mode: proactive first look when the conversation is empty
  useEffect(() => {
    if (!open || isActionMode || !chatLoaded || chatMessages.length > 0 || !proactiveQuery || !user?.uid || proactiveFired.current) return;
    proactiveFired.current = true;
    setGenerating(true);
    setActiveToolName("thinking");
    lazySendMessage(user.uid, proactiveQuery, {
      section,
      pagePath: pathname ?? "/admin",
    }).then((result) => {
      setChatMessages([{ role: "assistant", content: result.response, toolsUsed: result.toolsUsed, sources: result.sources }]);
      setActiveConvoId(result.conversationId);
      if (result.pendingActions?.length) setPendingActions(result.pendingActions);
    }).catch((err) => {
      console.warn("[AI Prompt] Proactive analysis failed:", err);
    }).finally(() => {
      setGenerating(false);
      setActiveToolName(null);
    });
  }, [open, isActionMode, chatLoaded, chatMessages.length, proactiveQuery, user?.uid, pathname, section]);

  async function handleGenerate() {
    if (!prompt.trim()) return;
    setGenerating(true);
    try {
      if (isActionMode) {
        // ─── Action mode: one-shot structured generation ───
        const pageContext = getPageContext(pathname);

        const fullPrompt = buildPrompt
          ? buildPrompt(prompt, enrichedDataContext || dataContext)
          : buildTrainedPrompt(section, prompt, enrichedDataContext || dataContext, {
              includeCompetitors: true,
              includeKPIs: true,
              includeSEOAlgorithms: true,
              pageContext,
            });

        const raw = await lazyGenerateText(fullPrompt);

        // Log to memory so Creeda AI remembers this action (fire-and-forget)
        if (user?.uid) {
          lazyLogActionToMemory(user.uid, prompt, raw, section, pathname).catch(() => {});
        }

        if (onResult) {
          onResult(raw);
          onClose();
        } else {
          setResult(raw);
          setShowResult(true);
        }
      } else {
        // ─── Chat mode: persistent memory via unified core (with tool calling) ───
        if (!user?.uid) {
          toast("Please sign in to use AI chat", "error");
          return;
        }
        const userMsg = prompt.trim();

        // Queue prompt if offline instead of making failing API call
        if (typeof window !== "undefined" && !navigator.onLine) {
          setOfflineQueue((q) => [...q, userMsg]);
          setChatMessages((prev) => [
            ...prev,
            { role: "user", content: `${userMsg} ⏸ *(queued — you're offline)*` },
          ]);
          setPrompt("");
          toast("You're offline — prompt queued and will send when connection restores", "info");
          setGenerating(false);
          return;
        }

        setChatMessages((prev) => [
          ...prev,
          { role: "user", content: userMsg },
          { role: "assistant", content: "" },
        ]);
        setPrompt("");

        // Stream text into the placeholder while tools run through the proxy
        setActiveToolName("thinking");
        let streamed = "";
        const msgResult = await lazySendMessage(user.uid, userMsg, {
          pagePath: pathname ?? "/admin",
          dataContext: enrichedDataContext || dataContext,
          section,
          includeCompetitors: true,
          includeKPIs: true,
          onText: (chunk) => {
            streamed += chunk;
            setActiveToolName(null);
            setChatMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === "assistant") {
                next[next.length - 1] = { ...last, content: streamed };
              }
              return next;
            });
          },
          onTool: (toolName) => setActiveToolName(toolName),
        });
        setActiveToolName(null);

        // Older prompts could emit a [HANDOFF:CODENAME] marker to switch
        // persona. There is one assistant now, so strip it if it still appears.
        const cleanResponse = msgResult.response.replace(/\[HANDOFF:[A-Z]+\]/g, "").trim();

        // Finalize the streamed message with tools and citations
        setChatMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") {
            next[next.length - 1] = {
              role: "assistant",
              content: cleanResponse || streamed,
              toolsUsed: msgResult.toolsUsed,
              sources: msgResult.sources,
            };
          }
          return next;
        });
        setActiveConvoId(msgResult.conversationId);

        // Store any pending actions for confirmation UI
        if (msgResult.pendingActions?.length) {
          setPendingActions((prev) => [...prev, ...msgResult.pendingActions!]);
        }

        // Tools that hand work to a background trigger return a requestId.
        // Track them so the UI can say the work is still running, and refresh
        // the conversation once the trigger posts the result.
        const started = (msgResult.toolsUsed ?? []).flatMap((tool) => {
          const response = tool.response as {
            background?: boolean;
            requestId?: string;
            skill?: string;
          };
          return response?.background && response.requestId
            ? [{ requestId: response.requestId, label: response.skill ?? tool.name }]
            : [];
        });
        if (started.length > 0) {
          setBackgroundRuns((prev) => [...prev, ...started]);
        }
      }
    } catch (err) {
      console.error("AI generation failed:", err);
      toast("AI generation failed — try again", "error");
      if (!isActionMode) {
        // Keep the user's prompt and whatever streamed, so nothing looks lost.
        setChatMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") {
            next[next.length - 1] = {
              ...last,
              content: last.content
                ? `${last.content}\n\n_Response interrupted — try again._`
                : "_Response failed — try again._",
            };
          }
          return next;
        });
        setActiveToolName(null);
      }
    } finally {
      setGenerating(false);
    }
  }

  function handleCopy() {
    navigator.clipboard.writeText(result);
    toast("Copied to clipboard");
  }

  function handleCopyChatMessage(content: string) {
    navigator.clipboard.writeText(content);
    toast("Copied to clipboard");
  }

  async function handleSaveNote(content: string) {
    try {
      const { saveSpecialistNote } = await import("@/lib/utils/ai-feedback");
      await saveSpecialistNote(content, CREEDA_AI_NAME, areaLabel || "Admin", section, pathname ?? "");
      toast("Note saved to AI Tasks", "success");
    } catch {
      toast("Failed to save note", "error");
    }
  }

  async function handleToggleHistory() {
    if (showHistory) {
      setShowHistory(false);
      return;
    }
    if (!user?.uid) return;
    try {
      const convos = await lazyGetConversationHistory(user.uid, 15);
      setPastConversations(convos);
    } catch (err) {
      console.warn("[AI Prompt] History loading failed:", err);
    }
    setHistoryQuery("");
    setRenamingId(null);
    setDeleteConfirmId(null);
    setShowHistory(true);
  }

  async function handleSwitchConversation(convoId: string) {
    if (!user?.uid || convoId === activeConvoId) return;
    try {
      const result = await lazySwitchConversation(user.uid, convoId);
      setChatMessages(
        result.messages.map((m: AIMessage) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
          sources: m.sources,
        }))
      );
      setActiveConvoId(convoId);
      setShowHistory(false);
      setHistoryQuery("");
    } catch (err) {
      console.error("[AI Prompt] Conversation switch failed:", err);
      toast("Failed to switch conversation", "error");
    }
  }

  async function handleNewChat() {
    if (!user?.uid) return;
    try {
      const conversationId = await lazyNewConversation(user.uid);
      setChatMessages([]);
      setActiveConvoId(conversationId);
      setShowHistory(false);
      setHistoryQuery("");
      setPendingActions([]);
    } catch (err) {
      console.error("[AI Prompt] New conversation failed:", err);
      toast("Failed to start new conversation", "error");
    }
  }

  function beginRename(convo: AIConversation) {
    setRenamingId(convo.id);
    setRenameValue(convo.title || "");
    setDeleteConfirmId(null);
  }

  async function handleRenameConversation(convoId: string) {
    const title = renameValue.trim();
    if (!title) return;
    try {
      await lazyRenameConversation(convoId, title);
      setPastConversations((prev) =>
        prev.map((convo) => (convo.id === convoId ? { ...convo, title } : convo)),
      );
      setRenamingId(null);
      setRenameValue("");
    } catch (err) {
      console.error("[AI Prompt] Conversation rename failed:", err);
      toast("Failed to rename conversation", "error");
    }
  }

  async function handleDeleteConversation(convoId: string) {
    if (!user?.uid) return;
    try {
      await lazyDeleteConversation(user.uid, convoId);
      setPastConversations((prev) => prev.filter((convo) => convo.id !== convoId));
      setDeleteConfirmId(null);

      // Deleting the active conversation creates a fresh one; reload either way
      // so the pane never points at a document that no longer exists.
      const result = await lazyGetCurrentMessages(user.uid);
      setChatMessages(
        result.messages.map((m: AIMessage) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
          sources: m.sources,
        })),
      );
      setActiveConvoId(result.conversationId);
      setPendingActions([]);
    } catch (err) {
      console.error("[AI Prompt] Conversation delete failed:", err);
      toast("Failed to delete conversation", "error");
    }
  }

  async function handleConfirmAction(actionId: string) {
    setConfirmingActionId(actionId);
    try {
      const result = await lazyConfirmAction(actionId);
      toast(`Action confirmed: ${result.name}`, "success");
      setPendingActions((prev) => prev.filter((a) => a.id !== actionId));
    } catch (err) {
      console.error("Confirm action failed:", err);
      toast("Failed to confirm action", "error");
    } finally {
      setConfirmingActionId(null);
    }
  }

  function handleRejectAction(actionId: string) {
    lazyRejectAction(actionId);
    setPendingActions((prev) => prev.filter((a) => a.id !== actionId));
    toast("Action rejected", "info");
  }

  function handlePreviewPage() {
    // Link the admin's own stylesheets so the preview uses the real design
    // system rather than a copy of it. `href` is already absolute.
    const stylesheets = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .map((link) => link.href)
      .filter(Boolean);

    const html = buildSectionPreview(result, section, stylesheets);
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");
  }

  function handleModify() {
    setShowResult(false);
    setPrompt(
      `Modify the following:\n\n${result.slice(0, 500)}${result.length > 500 ? "..." : ""}\n\nChanges requested: `,
    );
    textareaRef.current?.focus();
  }

  function handleReset() {
    setPrompt("");
    setResult("");
    setShowResult(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !isActionMode) {
      e.preventDefault();
      handleGenerate();
    }
  }

  // ─── Action Mode: Result View ──────────────────────
  if (isActionMode && showResult) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={`${section} — Result`}
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={handleReset}>
              New Prompt
            </Button>
            <Button variant="outline" size="sm" onClick={handleModify}>
              Modify
            </Button>
            {previewable && (
              <Button variant="outline" size="sm" onClick={handlePreviewPage}>
                {previewLabel}
              </Button>
            )}
            <div className="flex-1" />
            <Button variant="outline" size="sm" onClick={handleCopy}>
              Copy
            </Button>
            <Button size="sm" onClick={onClose}>
              Done
            </Button>
          </>
        }
      >
        <div className="rounded-lg border border-border bg-gray-10/50 p-5 text-sm text-gray-80 whitespace-pre-wrap max-h-[60vh] overflow-y-auto leading-relaxed">
          {result}
        </div>
      </Modal>
    );
  }

  // ─── Chat Mode: Conversational View ────────────────
  if (!isActionMode) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={CREEDA_AI_NAME}
        size="lg"
        footer={
          <Button
            size="sm"
            onClick={handleGenerate}
            isLoading={generating}
            disabled={!prompt.trim()}
          >
            Send
          </Button>
        }
      >
        <div className="flex flex-col h-[60vh] relative" style={{ '--sc': "var(--primary)" } as React.CSSProperties}>
          {/* ─── Onboarding Tour Overlay ─── */}
          {showOnboarding && (
            <div className="absolute inset-0 z-20 bg-card/96 backdrop-blur-sm rounded-xl flex flex-col items-center justify-center p-8">
              {/* Step dots */}
              <div className="flex gap-1.5 mb-6">
                {TOUR_STEPS.map((_, i) => (
                  <div
                    key={i}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      i === onboardingStep ? "w-6 bg-primary" : "w-2 bg-gray-20"
                    }`}
                  />
                ))}
              </div>

              {/* Step content */}
              <div className="text-center max-w-xs">
                <div
                  className="w-14 h-14 rounded-full flex items-center justify-center mb-4 mx-auto shadow-sm assistant-ring"
                >
                  <svg className="w-7 h-7 assistant-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3z" />
                  </svg>
                </div>
                <h3 className="text-base font-semibold text-gray-90 mb-2">
                  {TOUR_STEPS[onboardingStep].title}
                </h3>
                <p className="text-sm text-gray-60 leading-relaxed">
                  {TOUR_STEPS[onboardingStep].body}
                </p>
              </div>

              {/* Navigation */}
              <div className="mt-8 flex items-center gap-3">
                {onboardingStep > 0 && (
                  <button
                    onClick={() => setOnboardingStep((s) => s - 1)}
                    className="px-3 py-1.5 text-xs text-gray-50 hover:text-gray-80 transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                )}
                {onboardingStep < TOUR_STEPS.length - 1 ? (
                  <button
                    onClick={() => setOnboardingStep((s) => s + 1)}
                    className="px-4 py-1.5 rounded-lg text-sm font-medium text-white transition-colors cursor-pointer assistant-bg"
                  >
                    Next
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      localStorage.setItem("ai-onboarding-v1", "done");
                      setShowOnboarding(false);
                    }}
                    className="px-4 py-1.5 rounded-lg text-sm font-medium text-white transition-colors cursor-pointer assistant-bg"
                  >
                    Got it!
                  </button>
                )}
              </div>

              {/* Skip */}
              <button
                onClick={() => setShowOnboarding(false)}
                className="mt-3 text-xs text-gray-30 hover:text-gray-50 transition-colors cursor-pointer"
              >
                Skip (show again next time)
              </button>
            </div>
          )}
          {/* Chat toolbar */}
          <div className="flex items-center justify-end gap-1 pb-2 border-b border-border mb-2 shrink-0">
            {/* History + new conversation */}
            <div className="flex items-center gap-1">
              <button
                onClick={handleToggleHistory}
                className={`p-1 rounded transition-colors cursor-pointer ${showHistory ? "text-primary bg-primary/10" : "text-gray-50 hover:text-primary"}`}
                title="Conversation history"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                </svg>
              </button>
              <button
                onClick={handleNewChat}
                className="p-1 text-gray-50 hover:text-primary transition-colors cursor-pointer"
                title="New conversation"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
                </svg>
              </button>
            </div>
          </div>

          {/* Conversation history dropdown */}
          {showHistory && (
            <div className="border border-border rounded-lg bg-card mb-2 shrink-0 overflow-hidden">
              <div className="p-2 border-b border-border">
                <input
                  type="search"
                  value={historyQuery}
                  onChange={(event) => setHistoryQuery(event.target.value)}
                  placeholder="Search conversations…"
                  aria-label="Search conversations"
                  className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs text-gray-80 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div className="max-h-64 overflow-y-auto">
                {filteredConversations.length === 0 && (
                  <p className="px-3 py-3 text-xs text-gray-50 text-center">
                    {pastConversations.length === 0
                      ? "No past conversations"
                      : "No conversations match that search"}
                  </p>
                )}
                {filteredConversations.map((convo) => {
                  const updatedLabel = formatConversationDate(convo.updatedAt);
                  return (
                  <div
                    key={convo.id}
                    className={`flex items-center gap-1 px-2 py-1.5 border-b border-border/50 last:border-b-0 ${
                      convo.id === activeConvoId ? "bg-primary/10" : ""
                    }`}
                  >
                    {renamingId === convo.id ? (
                      <form
                        className="flex flex-1 min-w-0 items-center gap-1"
                        onSubmit={(event) => {
                          event.preventDefault();
                          handleRenameConversation(convo.id);
                        }}
                      >
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(event) => setRenameValue(event.target.value)}
                          maxLength={80}
                          aria-label="Conversation title"
                          className="flex-1 min-w-0 rounded border border-border bg-background px-1.5 py-1 text-xs text-gray-80 focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <button
                          type="submit"
                          title="Save name"
                          className="p-1 text-primary hover:bg-primary/10 rounded transition-colors cursor-pointer"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="Cancel rename"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameValue("");
                          }}
                          className="p-1 text-gray-50 hover:text-gray-80 rounded transition-colors cursor-pointer"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      </form>
                    ) : deleteConfirmId === convo.id ? (
                      <>
                        <span className="flex-1 min-w-0 truncate px-1 text-xs text-gray-70">
                          Delete “{convo.title || "Untitled"}”?
                        </span>
                        <button
                          onClick={() => handleDeleteConversation(convo.id)}
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium text-danger-text hover:bg-danger-soft transition-colors cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          onClick={() => setDeleteConfirmId(null)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-gray-50 hover:text-gray-80 transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleSwitchConversation(convo.id)}
                          className={`flex-1 min-w-0 rounded px-1 py-1 text-left hover:bg-primary/5 transition-colors cursor-pointer ${
                            convo.id === activeConvoId ? "text-primary font-medium" : "text-gray-70"
                          }`}
                        >
                          <span className="block truncate text-xs">{convo.title || "Untitled"}</span>
                          <span className="block text-[10px] text-gray-50 mt-0.5">
                            {convo.messages?.length || 0} messages
                            {updatedLabel && ` · ${updatedLabel}`}
                          </span>
                        </button>
                        <button
                          onClick={() => beginRename(convo)}
                          title="Rename conversation"
                          className="p-1 text-gray-50 hover:text-primary rounded transition-colors cursor-pointer"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
                        </button>
                        <button
                          onClick={() => {
                            setDeleteConfirmId(convo.id);
                            setRenamingId(null);
                          }}
                          title="Delete conversation"
                          className="p-1 text-gray-50 hover:text-danger-text rounded transition-colors cursor-pointer"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2" />
                          </svg>
                        </button>
                      </>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chat messages area */}
          <div className="flex-1 overflow-y-auto space-y-3 mb-3 pr-1">
            {!chatLoaded && (
              <div className="flex items-center justify-center py-8 text-sm text-gray-50">
                Loading conversation&hellip;
              </div>
            )}
            {chatLoaded && chatMessages.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div
                  className="w-14 h-14 rounded-full flex items-center justify-center mb-3 shadow-sm assistant-ring"
                >
                  <svg className="w-7 h-7 assistant-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3z" />
                  </svg>
                </div>
                <p className="text-sm text-gray-60 max-w-xs">{description}</p>
                <div className="mt-4 w-full max-w-sm space-y-1.5 text-left">
                  {pageCapabilities.map((capability) => (
                    <div
                      key={capability}
                      className="flex items-start gap-2 rounded-lg border border-border/60 bg-card/50 px-2.5 py-1.5"
                    >
                      <svg className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span className="text-xs text-gray-70">{capability}</span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-50 mt-3">
                  I remember our conversations and cite the page or post behind an answer.
                </p>
              </div>
            )}
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-gray-10 text-gray-80 border border-border rounded-bl-md border-l-2"
                  }`}
                  style={msg.role === "assistant" ? { borderLeftColor: "var(--sc)" } : undefined}
                >
                  {msg.role === "assistant" ? (
                    <Markdown content={msg.content} />
                  ) : (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  )}
                  {/* Tool usage badges */}
                  {msg.role === "assistant" && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-border/50">
                      <span className="text-[10px] text-gray-50 mr-1 self-center">Tools:</span>
                      {msg.toolsUsed.map((tool, ti) => (
                        <span
                          key={ti}
                          className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary text-[10px] px-2 py-0.5 font-medium"
                          title={JSON.stringify(tool.response, null, 2).slice(0, 300)}
                        >
                          <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />
                          </svg>
                          {tool.name.replace(/_/g, " ")}
                        </span>
                      ))}
                    </div>
                  )}
                  {msg.role === "assistant" && msg.sources && msg.sources.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-border/50">
                      <p className="text-[10px] uppercase tracking-wider text-gray-50 mb-1">Sources</p>
                      <ol className="space-y-0.5">
                        {msg.sources.map((source, sourceIndex) => (
                          <li key={`${source.url}-${sourceIndex}`} className="text-[11px] leading-snug">
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline"
                            >
                              {source.index ?? sourceIndex + 1}. {source.title}
                            </a>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {msg.role === "assistant" && msg.content && (
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        onClick={() => handleCopyChatMessage(msg.content)}
                        className="text-xs text-gray-50 hover:text-primary transition-colors cursor-pointer"
                      >
                        Copy
                      </button>
                      <span className="text-gray-30 text-xs">·</span>
                      <button
                        onClick={() => handleSaveNote(msg.content)}
                        className="text-xs text-gray-50 hover:text-primary transition-colors cursor-pointer"
                      >
                        Save Note
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {/* Pending action confirmation cards */}
            {pendingActions.length > 0 && (
              <div className="space-y-2">
                {pendingActions.map((action) => (
                  <div
                    key={action.id}
                    className="flex items-start gap-3 rounded-xl border border-warning-soft-line bg-warning-soft/40 p-3"
                  >
                    <div className="shrink-0 w-8 h-8 rounded-lg bg-warning-soft flex items-center justify-center">
                      <svg className="w-4 h-4 text-warning-text" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                        <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-warning-text">Action requires confirmation</p>
                      <p className="text-xs text-gray-60 mt-0.5">{action.impactSummary}</p>
                      <p className="text-[10px] text-gray-50 mt-1 font-mono">{action.toolName.replace(/_/g, " ")}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <Button
                          size="sm"
                          onClick={() => handleConfirmAction(action.id)}
                          isLoading={confirmingActionId === action.id}
                          className="text-xs! px-3! py-1! h-auto!"
                        >
                          Confirm
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRejectAction(action.id)}
                          className="text-xs! px-3! py-1! h-auto!"
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {generating && !lastChatContent && (
              <div className="flex justify-start">
                <div className="bg-gray-10 border border-border rounded-2xl rounded-bl-md px-4 py-3">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 bg-primary/60 rounded-full animate-bounce [animation-delay:300ms]" />
                    </div>
                    {activeToolName && activeToolName !== "thinking" && (
                      <span className="text-[10px] text-primary/70 font-medium animate-pulse">
                        Using {activeToolName.replace(/_/g, " ")}…
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input area */}
          <div className="border-t border-border pt-3">
            {backgroundRuns.length > 0 && (
              <div className="mb-2 flex items-start gap-2 rounded-lg border border-border/60 bg-card/50 px-2.5 py-1.5">
                <span className="mt-1 h-2 w-2 shrink-0 animate-pulse rounded-full bg-primary" />
                <span className="text-xs text-gray-70">
                  {backgroundRuns.length === 1
                    ? `${backgroundRuns[0].label} is running in the background — the result will appear here.`
                    : `${backgroundRuns.length} background tasks running — results will appear here.`}
                </span>
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, maxChars))}
              onKeyDown={handleKeyDown}
              placeholder={placeholder || `Ask Creeda AI about ${section.toLowerCase()}\u2026`}
              className="w-full min-h-16 max-h-32 rounded-lg border border-border bg-gray-10/50 px-4 py-2.5 text-sm text-gray-90 placeholder:text-gray-50 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30 resize-none leading-relaxed"
              disabled={generating}
              rows={2}
            />
            <p className="text-xs text-gray-30 mt-1">Enter to send &middot; Shift+Enter for new line &middot; Can use tools &middot; Memory persists</p>
          </div>
        </div>
      </Modal>
    );
  }

  // ─── Action Mode: Prompt View ──────────────────────
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={CREEDA_AI_NAME}
      size="lg"
      footer={
        <>
          <span className="text-xs text-gray-50 tabular-nums mr-auto">
            {prompt.length}/{maxChars}
          </span>
          <Button
            size="sm"
            onClick={handleGenerate}
            isLoading={generating}
            disabled={!prompt.trim() || prompt.length > maxChars}
          >
            Generate
          </Button>
        </>
      }
    >
      <div className="space-y-3" style={{ '--sc': "var(--primary)" } as React.CSSProperties}>
        <p className="text-sm text-gray-60">{description}</p>
        <textarea
          ref={textareaRef}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value.slice(0, maxChars))}
          placeholder={placeholder || `What would you like to create or analyze for ${section.toLowerCase()}?`}
          className="w-full min-h-48 max-h-[50vh] rounded-lg border border-border bg-gray-10/50 px-4 py-3 text-sm text-gray-90 placeholder:text-gray-50 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30 resize-y leading-relaxed"
          disabled={generating}
        />
      </div>
    </Modal>
  );
}
