import type { MetadataRoute } from "next";

/**
 * PWA manifest.
 *
 * Icons point at `/icon.svg` — the circular `--mk-brand-bright` disc built by
 * `scripts/build-favicon.mjs` — so an installed app shows the same icon as the
 * browser tab. They used to point at `/creedava-mark.svg`, the transparent
 * source mark whose thin green C sits on whatever background the launcher
 * chooses (and read as an empty box at small sizes).
 *
 * The previous entries were `/logo.webp` and `/creedava-logo-B-axbjNY.webp` —
 * the pre-redesign logo, with a content hash in the filename.
 * `background_color` was pure white; the site ground is cream (`--mk-paper`),
 * so an installed app flashed the wrong colour before first paint.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CreedaVA — Virtual Assistant Services",
    short_name: "CreedaVA",
    description:
      "Professional virtual assistant services for businesses. Save time, reduce costs, and scale your operations.",
    start_url: "/",
    display: "standalone",
    // --mk-paper / --mk-brand. Keep these in sync with app/globals.css.
    background_color: "#F7F7F2",
    theme_color: "#005148",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        // Maskable icons are cropped to a circle on Android. The disc fills
        // the square, so the crop stays entirely inside the green, and the
        // cream C's farthest pixel sits at 38.9% of the width — inside the
        // 40% safe-zone radius (measured).
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
