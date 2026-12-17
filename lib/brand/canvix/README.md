# Vendored Canvix template library

Source: https://github.com/mir-ashiq/canvix (MIT — see `LICENSE`), fetched 2026-12-17 from `main`.

These files are **not modified** except where noted, so the template data stays
true to upstream:

- `templates/*` — the 122 hand-authored templates + `variants.ts` (244 computed
  Aurora/Ink variants) = **366 templates**, plus `helpers.ts`, `fields.ts` and
  `index.ts`.
- `types.ts` — upstream `src/lib/types.ts`; one change: `aiProvenance.brief`
  no longer references `./agent/brief` (that module is not vendored).
- `editor-utils.ts` — only the `GRAPHICS` path table is kept (the rest of
  upstream's editor-utils — fonts catalog, palettes, snap helpers — is unused
  here).

Rendering lives in `lib/brand/canvix-render.tsx`; the fonts the templates use are
downloaded into `public/fonts/canvix/` by `scripts/fetch-canvix-fonts.mjs`.
