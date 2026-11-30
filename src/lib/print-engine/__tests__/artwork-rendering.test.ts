import { describe, expect, it } from "vitest";
import {
  clampElementToPrintableZone,
  computeFittedArtworkSizeMm,
  generateProofSvgDataUrl,
  isRenderableArtworkUrl,
  normalizeSvgMarkup,
  resolvePrintableZoneBounds,
  type DesignerCanvasElement,
} from "../index";

const SAMPLE_BOUNDS = resolvePrintableZoneBounds(
  {
    bleed_mm: 3,
    dpi: 300,
    printable_zone: { safe_margin_mm: 4 },
  },
  { width_mm: 100, height_mm: 100 }
);

describe("Artwork & logo rendering helpers", () => {
  it("normalizes SVG markup with missing viewBox or 0/% dimensions so it never renders 0x0", () => {
    const brokenSvg = `<svg width="0" height="100%"><circle cx="50" cy="50" r="40" fill="#EA580C"/></svg>`;
    const result = normalizeSvgMarkup(brokenSvg);

    expect(result.width).toBe(100);
    expect(result.height).toBe(100);
    expect(result.normalizedSvg).toContain('viewBox="0 0 100 100"');
    expect(result.normalizedSvg).toContain('width="100"');
    expect(result.normalizedSvg).toContain('height="100"');
    expect(result.normalizedSvg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(result.dataUrl.startsWith("data:image/svg+xml;base64,")).toBe(true);
  });

  it("preserves explicit viewBox dimensions and aspect ratio when normalizing SVG", () => {
    const wideSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200"/></svg>`;
    const result = normalizeSvgMarkup(wideSvg);

    expect(result.width).toBe(400);
    expect(result.height).toBe(200);
    expect(result.aspectRatio).toBe(2);
  });

  it("fits artwork proportionally inside printable bounds and clamps placement", () => {
    const fitted = computeFittedArtworkSizeMm(400, 200, SAMPLE_BOUNDS);
    expect(fitted.widthMm).toBeGreaterThan(fitted.heightMm);
    expect(fitted.widthMm).toBeLessThanOrEqual(SAMPLE_BOUNDS.printableWidthMm);
    expect(fitted.heightMm).toBeLessThanOrEqual(SAMPLE_BOUNDS.printableHeightMm);

    const outOfBoundsLogo: DesignerCanvasElement = {
      id: "logo-1",
      kind: "artwork",
      name: "brand.png",
      xMm: -10,
      yMm: 200,
      widthMm: fitted.widthMm,
      heightMm: fitted.heightMm,
      rotationDeg: 0,
      artworkUrl: "data:image/png;base64,iVBORw0KGgo=",
      artworkFileName: "brand.png",
      artworkFormat: "PNG",
    };

    const clamped = clampElementToPrintableZone(outOfBoundsLogo, SAMPLE_BOUNDS);
    expect(clamped.wasClamped).toBe(true);
    expect(clamped.element.xMm).toBeGreaterThanOrEqual(SAMPLE_BOUNDS.minXMm);
    expect(clamped.element.yMm + clamped.element.heightMm).toBeLessThanOrEqual(
      SAMPLE_BOUNDS.maxYMm + 0.01
    );
  });

  it("distinguishes renderable data URLs from fallback placeholder URLs", () => {
    expect(isRenderableArtworkUrl("data:image/png;base64,abc")).toBe(true);
    expect(isRenderableArtworkUrl("data:image/svg+xml;base64,abc")).toBe(true);
    expect(isRenderableArtworkUrl("https://storage.webtoprint.local/uploads/test.ai")).toBe(false);
    expect(isRenderableArtworkUrl(undefined)).toBe(false);
  });

  it("embeds <image> in proof SVG snapshot for PNG/SVG/PDF previews and renders fallback card otherwise", () => {
    const elements: DesignerCanvasElement[] = [
      {
        id: "art-png",
        kind: "artwork",
        name: "logo.png",
        xMm: 15,
        yMm: 15,
        widthMm: 30,
        heightMm: 20,
        rotationDeg: 0,
        artworkUrl: "data:image/png;base64,iVBORw0KGgo=",
        artworkFileName: "logo.png",
        artworkFormat: "PNG",
      },
      {
        id: "art-ai-fallback",
        kind: "artwork",
        name: "vector.ai",
        xMm: 50,
        yMm: 50,
        widthMm: 30,
        heightMm: 20,
        rotationDeg: 0,
        artworkFileName: "vector.ai",
        artworkFormat: "AI",
      },
    ];

    const dataUrl = generateProofSvgDataUrl({
      bounds: SAMPLE_BOUNDS,
      elements,
    });
    const decodedSvg = Buffer.from(
      dataUrl.replace("data:image/svg+xml;base64,", ""),
      "base64"
    ).toString("utf-8");

    expect(decodedSvg).toContain('<image href="data:image/png;base64,iVBORw0KGgo="');
    expect(decodedSvg).toContain("[AI] vector.ai");
    expect(decodedSvg).toContain("PREVIEW FALLBACK");
  });
});
