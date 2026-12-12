# CreedaVA — Architecture Guide

## Overview

CreedaVA is a virtual assistant services platform built with **Next.js 16** (App Router) + **Firebase** (Auth, Firestore, Cloud Functions, App Hosting, Storage) + **Tailwind CSS v4**. The app consists of a public marketing site, an admin CRM dashboard, and serverless cloud functions for integrations.

---

## Tech Stack

| Layer           | Technology                         |
| --------------- | ---------------------------------- |
| Framework       | Next.js 16 (App Router, Turbopack) |
| UI              | React 19, Tailwind CSS v4          |
| Language        | TypeScript 5.9                     |
| Auth            | Firebase Authentication (Google)   |
| Database        | Cloud Firestore                    |
| Storage         | Firebase Storage                   |
| Functions       | Firebase Cloud Functions (Node 24) |
| Hosting         | Firebase App Hosting (SSR/Node)    |
| AI              | Firebase AI (Gemini 3.8 Flash) |
| i18n            | Custom dictionary system (EN/ES)   |
| Testing         | Vitest + Testing Library           |

---

## Directory Layout

```
├── app/                        # Next.js App Router pages
│   ├── (marketing)/            # Public pages (wrapped in nav + footer layout)
│   │   ├── page.tsx            # Home page
│   │   ├── about/              # About page
│   │   ├── contact/            # Contact form
│   │   ├── faq/                # FAQ page
│   │   ├── forum/              # Community forum
│   │   ├── news/               # Blog / news
│   │   ├── services/           # Service catalog + packages
│   │   ├── privacy/            # Privacy policy
│   │   ├── terms/              # Terms of service
│   │   └── lp/                 # Landing pages
│   ├── (admin)/admin/          # Protected CRM dashboard
│   │   ├── analytics/          # Analytics dashboard
│   │   ├── blog/               # Blog content management
│   │   ├── bookings/           # Booking management
│   │   ├── contacts/           # Contact submissions
│   │   ├── customers/          # Customer management
│   │   ├── emails/             # Email templates & history
│   │   ├── forum/              # Forum moderation
│   │   ├── leads/              # Lead tracking
│   │   ├── marketing/          # Marketing campaigns
│   │   ├── seo/                # SEO management
│   │   ├── settings/           # App settings
│   │   └── studio/             # Image studio (images from free-form text)
│   ├── login/                  # Login page (no nav/footer)
│   ├── layout.tsx              # Root layout
│   └── globals.css             # Tailwind + design tokens
│
├── components/
│   ├── ui/                     # Reusable primitives (Button, Container, Input, etc.)
│   ├── layout/                 # Navbar, Footer
│   └── admin/                  # Admin-specific components (DataTable, Sidebar, etc.)
│
├── lib/
│   ├── firebase/               # Firebase SDK wrappers
│   │   ├── config.ts           # App initialization
│   │   ├── auth.ts             # Auth helpers (Google sign-in, domain restriction)
│   │   ├── auth-context.tsx    # React auth context provider
│   │   ├── firestore.ts        # Generic typed CRUD (fetchAll, create, update, etc.)
│   │   ├── storage.ts          # Firebase Storage helpers
│   │   ├── analytics.ts        # Firebase Analytics
│   │   ├── ai.ts / ai-lazy.ts  # Gemini AI integration (lazy-loaded)
│   │   ├── translate.ts        # Auto-translation (fire-and-forget + on-demand)
│   │   ├── cloud-functions.ts  # Cloud function HTTP wrappers
│   │   ├── forum-auth.ts       # Forum authentication helpers
│   │   ├── seo.ts              # SEO data management
│   │   └── index.ts            # Barrel export
│   ├── i18n/                   # Internationalization
│   │   ├── en.ts               # English dictionary
│   │   ├── es.ts               # Spanish dictionary
│   │   ├── context.tsx         # i18n React context
│   │   └── index.ts            # Barrel export
│   ├── types/                  # TypeScript type definitions
│   │   ├── content.ts          # Blog, forum, translation types
│   │   ├── crm.ts              # CRM entity types (customers, leads, projects)
│   │   └── index.ts            # Barrel export
│   └── utils/                  # Pure utility functions
│       ├── csv.ts              # CSV export helper
│       ├── ltv.ts              # Customer lifetime value computation
│       └── ai-data-context.ts  # AI data context builder
│
├── hooks/                      # Custom React hooks
│   ├── useCollection.ts        # Firestore collection subscription hook
│   └── useScheduledReports.ts  # Report scheduling hook
│
├── functions/                  # Firebase Cloud Functions (Node.js 24)
│   └── src/
│       ├── index.ts            # Function barrel export
│       ├── admin.ts            # Admin API functions
│       ├── email.ts            # Email sending (Nodemailer)
│       ├── calendar.ts         # Google Calendar integration
│       ├── ads.ts              # Google Ads integration
│       ├── google-analytics.ts # GA data retrieval
│       ├── google-business.ts  # Google Business Profile
│       ├── google-drive.ts     # Google Drive integration
│       ├── google-sheets.ts    # Google Sheets integration
│       ├── search-console.ts   # Search Console data
│       ├── scheduled-reports.ts # Daily/weekly/monthly digest emails
│       ├── scheduled-sync.ts   # Daily Google service sync
│       ├── scheduled-cleanup.ts # Retention jobs for analytics/SEO collections
│       ├── seo-schedules.ts    # SEO agent daily skill rotation + manual trigger
│       ├── triggers.ts         # Firestore triggers
│       └── webhooks.ts         # Webhook handlers
│
├── __tests__/                  # Test suite (Vitest)
│   ├── setup.ts                # Test setup (jest-dom matchers)
│   ├── components/ui/          # Component tests
│   └── lib/                    # Unit tests for lib modules
│
├── public/                     # Static assets
└── docs/                       # Project documentation
```

---

## Route Groups

### `(marketing)` — Public Pages

Server-rendered marketing pages. The group `layout.tsx` wraps all pages with `<Navbar />` + `<Footer />`. Each page exports `const metadata: Metadata` for SEO.

### `(admin)` — Protected Dashboard

Client-side CRM dashboard behind `ProtectedRoute`. The admin layout provides a sidebar, topbar, and breadcrumb navigation. All admin pages use `"use client"` for interactivity.

### `login/` — Auth Page

Standalone login page (no nav/footer). Supports Google sign-in restricted to `@creedava.com` domain.

---

## Firebase Architecture

### Authentication

- Provider: Google Sign-In only
- Domain restriction: `creedava.com` (enforced in `auth.ts`)
- React context: `AuthContext` in `lib/firebase/auth-context.tsx`

### Firestore

- Generic typed CRUD in `lib/firebase/firestore.ts`
- Functions: `fetchAll<T>()`, `fetchOne<T>()`, `create()`, `update()`, `remove()`, `subscribe()`
- Real-time subscriptions via `useCollection` hook

### Storage

- Used for blog images, customer attachments
- Helpers in `lib/firebase/storage.ts`

### Cloud Functions

- Runtime: Node.js 24
- Codebase: `functions/` directory with separate `package.json`
- Key integrations: Email (Nodemailer), Google Calendar, Ads, Search Console, Analytics, Business Profile, Drive, Sheets
- Triggers: Firestore document writes
- Scheduled: Cron-based background tasks

### AI (Gemini)

- All model calls go through `/api/ai` so the key never reaches the browser.
- Firebase AI SDK with Gemini 3.8 Flash. Gemini 3.x spends output tokens on
  thinking unless `thinkingConfig: { thinkingBudget: 0 }` is set, and SDK 0.24.1
  does not type that field, so it is passed through explicitly. The SEO writer
  also sets `responseMimeType: "application/json"`: measured 2026-12-12, a long
  article came back with an unescaped quote and failed to parse.
- Embeddings stay on `gemini-embedding-001`. `gemini-embedding-002` is listed by
  the API but answers `404 … not found for API version v1beta` — the list is not
  evidence a model is callable.
- Auto-translates forum/blog content to supported locales
- Lazy-loaded to reduce bundle size (`ai-lazy.ts`)
- Two modes: fire-and-forget (after create) and on-demand (first view)

**Retrieval (`/api/knowledge`)** — the assistant answers from Creeda's own corpus
using semantic search, not keyword matching:

| Piece | Where |
|---|---|
| chunking (900 chars, 150 overlap) | `lib/utils/text-chunks.ts` |
| embeddings (`gemini-embedding-001`, 768 dims) | `lib/server/embeddings.ts` |
| exact kNN over stored vectors | `app/api/knowledge/route.ts` |
| vectors | `ai-embeddings` (default-deny in rules; admin SDK only) |
| freshness | `syncBlogEmbeddings` (`functions/src/blog-embeddings.ts`) |
| curated passages | `scripts/backfill-embeddings.mjs --apply` |

Exact kNN, deliberately: at a few thousand chunks it beats an ANN index and
needs no index to exist. Past ~10k chunks, swap in `findNearest`; the vectors are
already the right shape. Keyword ranking remains as an explicit fallback.

The corpus maintains itself for blog content: an `onDocumentWritten` trigger on
`blog/{postId}` re-chunks both languages and rewrites only the chunks whose text
changed, so a status toggle costs no embedding calls and a deleted post's chunks
are pruned. It embeds before it writes, so a mid-embed failure cannot leave
deletions without replacements. The curated company passages have no document to
watch and still need the script.

The chunker is duplicated into `functions/src/seo/text-chunks.ts` because
`functions/` is a separate TypeScript project and cannot import from `lib/`.
`functions/__tests__/text-chunks-parity.test.ts` reads the app copy and fails on
drift — the same guard used for `thumbnails.ts` and `blog-body.ts`.

**Keyword intelligence** — one source, and it is measured:

`keyword-gaps` (written by the SEO agent from Search Console and live SERPs) is
ranked by `lib/utils/keyword-intelligence.ts`. Both the chat tool
`get_keyword_opportunities` and the admin Keywords page read that one ranker.
Nothing generates keywords, and a term with no volume says "volume not measured"
rather than showing a zero.

The **`content-draft`** skill closes the loop from a measured gap to a written
draft without waiting for the Sunday synthesizer: `chooseGap` →
`writeDiscoveryBriefs` (`functions/src/seo/discovery-briefs.ts`) →
`writeBlogDraftsFromBriefs`. It spends zero search queries. A requested keyword
that no gap covers returns null rather than drafting something else, and a
consumed brief is never resurrected into the queue. Drafts land as
`status: "draft"` and 404 until an admin publishes them.

---

## Internationalization (i18n)

Custom dictionary-based system (no external library):

- **Dictionaries**: `lib/i18n/en.ts` (English), `lib/i18n/es.ts` (Spanish)
- **Context**: `lib/i18n/context.tsx` provides `useDict()` hook
- **Type safety**: `Dictionary` type derived from English with `Widen<T>` utility for locale-safe string widening
- **Content translation**: Separate from UI dictionaries — uses Gemini AI for user-generated content in forum/blog

### Two locale sources, and which one wins

| Consumer | Reads |
|---|---|
| Server components (`getDictionary()`) | the `creedava-lang` **cookie** |
| Client components (`LanguageProvider`) | **localStorage**, which it then copies into the cookie |

Both start from English: the provider initialises to `en` so the first client
render matches the server, then swaps after the lazy `import("./es")` resolves.
`<html lang>` is set by that provider, so `app/layout.tsx` hardcodes `lang="en"`
for the pre-hydration document.

Measured 2026-11-23 on `next start`, driving all four cookie/localStorage
combinations on `/about` and comparing the server-rendered `<h1>` against the
client-rendered footer heading: **all four reach a consistent state** —
`es`/`es` and no-cookie/`es` end Spanish, `es`/none and `es`/`en` end English
(the provider overwrites the cookie). No combination was observed leaving a
Spanish body above an English footer.

Still unverified: an owner-reported "About appears as ES in the sub links" could
not be reproduced from a cold load on any marketing route — every English page
renders zero Spanish labels, and the ES footer/nav is fully translated
(`Empresa → Nosotros | Noticias y Blog | Precios | Contacto`). The only Spanish
string in the English HTML is the language toggle's deliberate
`aria-label="Cambiar a español"`.

---

## Design System

### Brand Colors (defined via `@theme` in `globals.css`)

| Token             | Hex       | Tailwind Class     |
| ----------------- | --------- | ------------------ |
| Primary           | `#005148` | `bg-primary`       |
| Primary Light     | `#007A6D` | `text-primary-light` |
| Navy / Foreground | `#002D72` | `text-foreground`  |
| Gray 10           | `#F9FBFF` | `bg-gray-10`       |
| Gray 20           | `#F2F4F8` | `bg-gray-20`       |
| Gray 30           | `#DDE1E6` | `text-gray-30`     |
| Gray 40           | `#C1C7CD` | `border-border`    |
| Gray 50           | `#6D747D` | `text-gray-50`     |
| Gray 60           | `#6D747D` | `text-gray-60`     |
| Gray 70           | `#697077` | `text-gray-70`     |
| Gray 80           | `#4D5358` | `text-gray-80`     |
| Gray 100          | `#002D72` | `text-gray-100`    |

Values transcribed from `app/globals.css` on 2026-11-30; that file is
authoritative if the two ever diverge again. This table previously listed
`#C5CDE0`, `#8892A8` and `#4D5B7C` for gray-30/50/70, none of which has been in
the stylesheet for some time.

**The table is light theme only.** `:root[data-theme="dark"]` redefines
`--gray-10` (`#202124`) and `--gray-50` (`#8b949e`, 4.85:1 on `--card`, which
passes) among others — read the stylesheet for the dark ramp.

**Only `gray-10`…`gray-100` are overridden by this project.** `gray-200`…
`gray-900` are Tailwind's own and never follow the theme — `bg-gray-100` resolves
to the project's navy, not Tailwind's light grey.

`--gray-50` and `--gray-60` are the same colour **on purpose**: no step on the
scale is both lighter and WCAG AA-compliant on white. `--gray-50` was `#A2A9B0`
(2.38:1, failing) until 2026-11-29. A caption over a `--gray-20` surface still
needs `--gray-60` or darker (4.29:1 otherwise).

### Typography

- Font: **Roboto** (300/400/500/700) via `next/font/google`
- CSS variable: `--font-roboto`

### UI Components (`components/ui/`)

| Component   | Props                                    |
| ----------- | ---------------------------------------- |
| `Button`    | `variant`, `size`, `isLoading`, `fullWidth` |
| `Container` | `size` (sm / md / lg / xl / full)        |
| `Input`     | Standard input with styled wrapper       |
| `Textarea`  | Standard textarea with styled wrapper    |
| `WorldMap`  | Interactive SVG world map                |

All exported via barrel `components/ui/index.ts`.

---

## Key Conventions

1. **Server Components by default** — only add `"use client"` when using hooks, event handlers, or browser APIs
2. **Path alias** — `@/*` maps to project root. Always use `@/components/ui`, `@/lib/firebase`, etc.
3. **HTML entities** — use `&apos;` not `'` in JSX text (React/ESLint enforced)
4. **No shadcn/ui** — custom primitives only
5. **Server-side Firebase** — use `lib/firebase-admin.ts` (Admin SDK) in Server Components and API routes; never import `lib/firebase/config.ts` (client SDK) from server code
6. **Barrel exports** — all modules use `index.ts` re-exports
7. **Icons** — inline SVG with `stroke="currentColor"`, no icon library
