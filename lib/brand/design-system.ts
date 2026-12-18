/**
 * CreedaVA canvas design system — the palette and composition skill the
 * studio's layout designer is given.
 *
 * The colours are the `--mk-*` tokens from `app/globals.css` (the marketing
 * surface the blog generator writes with). A test compares this table to that
 * stylesheet, so a token change fails loudly instead of leaving the image
 * studio off-brand.
 */

export const PALETTE = {
  paper: "#F7F7F2",
  paperDeep: "#EDEDE4",
  white: "#FFFFFF",
  line: "#E2E2DE",
  lineStrong: "#CFD0CA",
  ink: "#0B2135",
  inkSoft: "#2C4460",
  inkMute: "#566B85",
  brand: "#005148",
  brandBright: "#007A6D",
  brandDeep: "#06211D",
  accent: "#3FD9C0",
  accentSoft: "#D8F5EF",
  navy: "#002D72",
  navyDeep: "#001B47",
  navyBright: "#2E6FD4",
  navySoft: "#E8EFF9",
  navyLine: "#C6D7EE",
} as const;

/** The design skill: how a CreedaVA social graphic is composed. */
export const CANVAS_DESIGN_RULES = `CREEDAVA DESIGN SKILL — how a CreedaVA social graphic is built.

1. COLOUR — only the palette below. Never invent another colour.
Grounds: paper #F7F7F2 (cream, default), white #FFFFFF, paper-deep #EDEDE4,
  brand-deep #06211D (dark green), navy-deep #001B47 (dark blue, sparingly).
Text on light: ink #0B2135 (headings), ink-soft #2C4460 (body), ink-mute #566B85 (meta).
Text on dark: paper #F7F7F2. accent #3FD9C0 works ONLY on brand-deep / navy-deep.
Marks: brand #005148 (green CTA/marks), brand-bright #007A6D, accent #3FD9C0,
  accent-soft #D8F5EF (chip fills on light), navy #002D72 (one element, rarely).
Rules: flat colour is the house style — solid fills. At most ONE gradient per
  design and only between two palette colours. Never put ink on brand-deep.
  Never use accent as a text colour on a light ground. Body text must contrast ≥4.5:1.

2. TYPOGRAPHY — house trio (pick fontFamily from the list below)
- Headline: "Poppins" bold 700 — 76–120 px, lineHeight 1.0–1.1, letterSpacing -1 to -3.
  On a 1080 square start near 96 px; the headline should own the canvas.
- Subhead: "Inter" bold 700 — 32–44 px, lineHeight 1.2–1.35.
- Body copy: "Inter" 400 — 28–36 px, lineHeight 1.3–1.45.
- Eyebrow / label / meta: "DM Mono" 700 UPPERCASE — 20–24 px, letterSpacing 2–4.
- CTA pill: label "Inter" 700 — 26–30 px, centred in the pill — text x = pill x,
  width = pill width, align "center"; pill 80–96 px tall, cornerRadius = height / 2.
- Round up: when a range feels borderline, go one step larger and bolder, not
  smaller. Keep the headline bold and generous — the canvas has the room.
- Any other family on the list is allowed for one accent word only. Never mix
  more than two families in a design.
- One idea per text block. Headline ≤ 7 words; body ≤ 22 words. No paragraphs.

3. CANVAS & SPACING
- 72 px outer margin on all sides; nothing important inside 48 px of an edge.
- Spacing and sizes in multiples of 8.
- Leave 30–40% of the canvas empty. Whitespace is the layout.
- Align all text to one left edge (or one centre axis) — never both.
- Bottom area holds either one CTA pill OR one short footer line, not both stacked.

4. LAYOUT PLAYBOOK — pick one, then vary it so it never matches the recent list
A "Hero left": huge headline top-left, short subhead, pill CTA bottom-left;
  one big soft ellipse bleeding off the right edge.
B "Centred statement": short headline centred, hairline rules above and below,
  one accent star or a big quotation mark shape.
C "Stat card": one big numeral (accent on dark, brand on light) with a 2-line
  label under it and a thin rule above.
D "Split band": full-width brand-deep band across the bottom or middle holding
  the headline in paper; the other half has the eyebrow, logo and accent line.
E "Corner burst": a large ellipse or rotated rect in accent-soft bleeding off
  a corner behind a white card; headline lives on the card.
F "Stacked editorial": eyebrow, rule, headline, body, CTA with generous spacing;
  one thin accent line is the only ornament.
G "Frame": brand-deep ground with a paper card inset (cornerRadius 28–44),
  content inside the card with 56 px padding, logo on the card.
H "Diagonal": one rotated rect (-18° to 18°) bleeding from a corner in
  brand-bright or accent-soft; text over the clean side.

5. ELEMENT VOCABULARY
- rect: flat fill; use as pills (cornerRadius = height / 2), cards, bands, blocks.
- ellipse: blooms (opacity 0.10–0.25) or accent marks; circles.
- line: hairlines (1–2 px) and rules (4–8 px). A full-width rule splits a layout.
- star / triangle: small accent marks only, 40–120 px, optionally rotated.
- sticker: at most ONE emoji, only when the brief names a concept it helps —
  96–180 px wide. Never a sticker as the only decoration.
- image: a REAL photograph from Unsplash, cropped into the box. See §6.
- logo: the CreedaVA C mark, tone "brand" / "ink" / "paper" / "white" / "accent".
  Use it ALWAYS, exactly once: 44–80 px wide, top-left with 72 px margin (or
  bottom-right when the top-left is taken), clear space around it. On a dark
  ground use tone "paper"; on a light ground use "brand" or "ink". Pair it with
  a text block "CreedaVA" (Poppins 700, 26–34 px, same colour) to its right
  when there is room.
- Text element x/y is the TOP-LEFT of the box; "width" is the wrap width.
  A headline at fontSize S fits about 936 / (0.58 × S) characters per line —
  e.g. 96 px ≈ 17 characters per line on a square. Keep headlines to 1–3 lines;
  reduce fontSize before letting a word break awkwardly.
- Element order is z-order: background shapes first, then text, then logo.

6. PHOTOGRAPHS (the "image" element)
- A photo is a rectangle: {"type":"image","x":72,"y":560,"width":936,"height":540,
  "query":"woman laptop office","cornerRadius":28,"rotation":0,"opacity":1}.
- "query" is 1–3 plain nouns a stock library actually indexes: "team meeting
  office", "woman laptop desk", "headset customer support", "small business
  owner". Never a sentence, never a brand name, never a code or an abstract idea.
- Use a photo when the brief is about a real thing (phone calls, offices, staff,
  customers, clients, paperwork). Use 0 or 1 photo for most layouts; never more
  than 2. A stat or quote layout reads better with NO photo.
- The photo is a big rectangle — at least 30% of the canvas, 40–60% for a hero
  photo. Never a tiny thumbnail. Give it cornerRadius 20–40; a full-bleed photo
  runs edge to edge (x:0, y:0, width:W, height:H) with only a corner radius if
  it sits inside the layout.
- Text NEVER sits directly on a photo (the photo is busy and unreadable). Put
  text on a solid ground beside it, or add a solid palette rect behind the text
  (a card/band). Photos and text must not overlap.
- The server fetches the photo; if none is found the element is dropped and the
  layout must still read without it.`;
