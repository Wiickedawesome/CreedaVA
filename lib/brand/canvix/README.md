# Vendored Canvix types

Source: https://github.com/mir-ashiq/canvix (MIT — see `LICENSE`), fetched 2026-
12-17 from `main`.

Only `types.ts` remains from upstream: the element document model (text, shape,
line, sticker, image elements and their factories). One change: `aiProvenance.brief`
no longer references `./agent/brief` (that module is not vendored).

The template collection (122 templates + 244 variants), `editor-utils.ts` and the
helpers were removed on 2026-12-17. The studio no longer picks a template — the
art director model designs each post from scratch (see
`lib/brand/creative-design.ts` and `lib/brand/design-system.ts`).

Rendering lives in `lib/brand/canvix-render.tsx`; the 52 font families it draws
with are downloaded into `public/fonts/canvix/` by `scripts/fetch-canvix-fonts.mjs`.
