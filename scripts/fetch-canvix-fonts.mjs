#!/usr/bin/env node
/**
 * Downloads the static Google Font TTFs used by the vendored Canvix templates
 * (`lib/brand/canvix/`) into `public/fonts/canvix/`.
 *
 * Satori (next/og) cannot read the WOFF2 Google serves to modern browsers, so
 * each (family, weight) pair is requested with a plain fetch that gets a TTF
 * URL back, then saved as `<slug>-<weight>.ttf`. A manifest is written next to
 * the files so the renderer can resolve family → files without hard-coding the
 * list.
 *
 * Run once (`node scripts/fetch-canvix-fonts.mjs`); the TTFs are committed.
 * Re-run with `--force` to redownload.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** family → weights the 366 vendored templates actually request. */
const FAMILIES = {
  "Abril Fatface": [400],
  Allura: [400],
  "Amatic SC": [700],
  Anton: [400],
  Archivo: [700],
  "Archivo Black": [400],
  "Bebas Neue": [400],
  "Bodoni Moda": [400, 700],
  Bungee: [400],
  Caveat: [400, 700],
  Cinzel: [400, 700],
  Comfortaa: [400, 700],
  "Cormorant Garamond": [400, 700],
  "DM Mono": [400, 700],
  "DM Sans": [400, 700],
  "Dancing Script": [400, 700],
  "EB Garamond": [400, 700],
  Epilogue: [400, 700],
  Figtree: [400],
  Fraunces: [400, 700],
  "Great Vibes": [400],
  "Indie Flower": [400],
  Inter: [400, 700],
  Kalam: [400, 700],
  Lobster: [400],
  Lora: [400, 700],
  "Luckiest Guy": [400],
  Manrope: [400, 700],
  Marcellus: [400],
  "Marcellus SC": [400, 700],
  Merriweather: [400, 700],
  Monoton: [400],
  Montserrat: [700],
  Nunito: [400, 700],
  Outfit: [400, 700],
  Pacifico: [400, 700],
  Parisienne: [700],
  "Passion One": [400],
  "Playfair Display": [400, 700],
  Poppins: [400, 700],
  Prata: [400],
  Quicksand: [400, 700],
  Raleway: [700],
  Righteous: [400],
  Rye: [400],
  Sacramento: [700],
  "Shadows Into Light": [400],
  Sora: [400, 700],
  "Space Grotesk": [400, 700],
  "Space Mono": [400, 700],
  "Titan One": [400],
  "Work Sans": [400],
};

/** Families that set `italic: true` at weight 400 in some template. */
const ITALIC_FAMILIES = [
  "Bodoni Moda",
  "Cormorant Garamond",
  "EB Garamond",
  "Fraunces",
  "Inter",
  "Lora",
  "Playfair Display",
  "Prata",
];

const OUT_DIR = path.join(process.cwd(), "public", "fonts", "canvix");

function slug(family) {
  return family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function ttfUrl(family, weight, italic = false) {
  const q = italic
    ? `${family.replace(/ /g, "+")}:ital,wght@1,${weight}`
    : `${family.replace(/ /g, "+")}:wght@${weight}`;
  const res = await fetch(`https://fonts.googleapis.com/css2?family=${q}`);
  if (!res.ok) return null;
  const css = await res.text();
  const match = css.match(/src:\s*url\(([^)]+)\)/);
  return match ? match[1] : null;
}

async function main() {
  const force = process.argv.includes("--force");
  await mkdir(OUT_DIR, { recursive: true });
  const manifest = {};
  let ok = 0;
  let failed = 0;

  const { readFile } = await import("node:fs/promises");

  for (const [family, weights] of Object.entries(FAMILIES)) {
    manifest[family] = [];
    for (const weight of weights) {
      let name = `${slug(family)}-${weight}.ttf`;
      let dest = path.join(OUT_DIR, name);

      let buf = null;
      if (!force) {
        try {
          buf = await readFile(dest);
        } catch {
          buf = null;
        }
      }

      if (!buf) {
        let url = await ttfUrl(family, weight);
        // Some display faces ship a single 400 cut. Register that file under
        // the requested weight so Satori's weight matching still resolves it.
        if (!url && weight !== 400) {
          url = await ttfUrl(family, 400);
          if (url) {
            name = `${slug(family)}-400.ttf`;
            dest = path.join(OUT_DIR, name);
          }
        }
        if (!url) {
          console.error(`no TTF url for ${family} ${weight}`);
          failed += 1;
          continue;
        }
        const res = await fetch(url);
        if (!res.ok) {
          console.error(`download failed ${family} ${weight}: ${res.status}`);
          failed += 1;
          continue;
        }
        buf = Buffer.from(await res.arrayBuffer());
        await writeFile(dest, buf);
      }

      // TrueType ('\0\1\0\0'), OpenType ('OTTO') or a collection ('ttcf').
      const magic = buf.subarray(0, 4).toString("hex");
      const isFont = ["00010000", "4f54544f", "74746366"].includes(magic);
      if (!isFont) {
        console.error(`not a font file for ${family} ${weight}: ${magic}`);
        failed += 1;
        continue;
      }
      manifest[family].push({ weight, file: name });
      ok += 1;
    }

    if (ITALIC_FAMILIES.includes(family)) {
      const name = `${slug(family)}-400-italic.ttf`;
      const dest = path.join(OUT_DIR, name);
      let buf = null;
      if (!force) {
        try {
          buf = await readFile(dest);
        } catch {
          buf = null;
        }
      }
      if (!buf) {
        const url = await ttfUrl(family, 400, true);
        if (url) {
          const res = await fetch(url);
          if (res.ok) {
            buf = Buffer.from(await res.arrayBuffer());
            await writeFile(dest, buf);
          }
        }
      }
      if (!buf) {
        console.error(`no italic TTF for ${family}`);
        failed += 1;
        continue;
      }
      manifest[family].push({ weight: 400, style: "italic", file: name });
      ok += 1;
    }
  }

  await writeFile(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(`fonts saved: ${ok}, failed: ${failed}, families: ${Object.keys(manifest).length}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
