import { ImageResponse } from "next/og";
import { BRAND_CREAM, brandMarkDataUrl } from "@/lib/brand/mark";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/**
 * Apple touch icon — the real C mark on the lighter brand green.
 *
 * This must draw the actual logo, not a letter. Google's favicon picker reads
 * `apple-touch-icon` as well as `rel="icon"`; this route used to be a plain
 * sans-serif "C", and Google put that plain letter next to search results
 * while the browser tab showed the real mark. The ground is `--mk-brand-bright`
 * (#007A6D), matching `app/favicon.ico` / `app/icon.svg` from
 * `scripts/build-favicon.mjs` — the darker `--mk-brand` read almost black at
 * icon size.
 *
 * Keep it square and full-bleed: iOS applies its own rounded mask, and a
 * transparent touch icon gets composited onto black.
 */
const ICON_GROUND = "#007A6D";
const MARK_WIDTH = 104;
const MARK_HEIGHT = 118;

export default function AppleIcon() {
  const mark = brandMarkDataUrl(BRAND_CREAM);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: ICON_GROUND,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {/* Plain <img>: next/image is unsupported in ImageResponse, and the
            source is a base64 data URL so there is nothing to optimise. */}
        {mark ? <img src={mark} alt="" width={MARK_WIDTH} height={MARK_HEIGHT} /> : null}
      </div>
    ),
    { ...size },
  );
}
