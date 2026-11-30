import type {
  DesignConfig,
  ProductDivision,
  ProductionBatchFile,
  ProductRow,
} from "@/types";

export const MM_PER_INCH = 25.4;

export interface PrintCanvasDimensions {
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMarginMm: number;
  totalWidthMm: number;
  totalHeightMm: number;
  safeWidthMm: number;
  safeHeightMm: number;
  dpi: number;
  totalWidthPx: number;
  totalHeightPx: number;
  trimWidthPx: number;
  trimHeightPx: number;
}

/**
 * Coordinates in millimeters relative to the top-left of the full bleed canvas
 * (`0..totalWidthMm`, `0..totalHeightMm`).
 * - Bleed boundary: `[0, 0, totalWidthMm, totalHeightMm]`
 * - Trim boundary: `[bleedMm, bleedMm, bleedMm + trimWidthMm, bleedMm + trimHeightMm]`
 * - Safe/Printable Zone boundary: `[minXMm, minYMm, maxXMm, maxYMm]`
 */
export interface PrintableZoneBoundsMm {
  totalWidthMm: number;
  totalHeightMm: number;
  trimLeftMm: number;
  trimTopMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  minXMm: number;
  minYMm: number;
  maxXMm: number;
  maxYMm: number;
  printableWidthMm: number;
  printableHeightMm: number;
  bleedMm: number;
  safeMarginMm: number;
  dpi: number;
}

export type CanvasElementKind = "text" | "artwork";

export interface DesignerCanvasElement {
  id: string;
  kind: CanvasElementKind;
  name: string;
  /** X position in mm from top-left of full bleed canvas */
  xMm: number;
  /** Y position in mm from top-left of full bleed canvas */
  yMm: number;
  /** Width in mm */
  widthMm: number;
  /** Height in mm */
  heightMm: number;
  /** Rotation angle in degrees (-180 to 180 or 0 to 360) */
  rotationDeg: number;
  /** Text content (when kind === "text") */
  text?: string;
  fontFamily?: string;
  fontSizePt?: number;
  colorHex?: string;
  /** Artwork metadata (when kind === "artwork") */
  artworkUrl?: string;
  artworkFileName?: string;
  artworkFormat?: SupportedArtworkFormat;
  artworkFileSizeBytes?: number;
}

export interface ClampedElementResult<
  T extends Pick<
    DesignerCanvasElement,
    "xMm" | "yMm" | "widthMm" | "heightMm" | "rotationDeg"
  > = DesignerCanvasElement,
> {
  element: T;
  wasClamped: boolean;
  clampedAxes: ("x" | "y" | "width" | "height")[];
}

export type SupportedArtworkFormat = "PDF" | "SVG" | "AI" | "PNG";

export const SUPPORTED_ARTWORK_FORMATS: readonly SupportedArtworkFormat[] = [
  "PDF",
  "SVG",
  "AI",
  "PNG",
] as const;

export const MAX_ARTWORK_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export interface ArtworkFileValidationInput {
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  maxSizeBytes?: number;
}

export type ArtworkFileValidationResult =
  | {
      ok: true;
      format: SupportedArtworkFormat;
      normalizedExtension: string;
      sizeBytes: number;
    }
  | {
      ok: false;
      code:
        | "EMPTY_FILENAME"
        | "UNSUPPORTED_FORMAT"
        | "INVALID_FILE_SIZE"
        | "FILE_TOO_LARGE";
      message: string;
    };

export interface ProductionOutputManifest {
  outputDirName: string;
  pdfPath: string;
  pngPath: string;
  csvZipOrFiles: ProductionBatchFile[];
  dimensions: PrintCanvasDimensions;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function mmToPixels(mm: number, dpi: number): number {
  return Math.round((mm / MM_PER_INCH) * dpi);
}

export function pixelsToMm(px: number, dpi: number): number {
  if (dpi <= 0) return 0;
  return round2((px / dpi) * MM_PER_INCH);
}

export function computePrintCanvasDimensions(
  product: Pick<ProductRow, "bleed_mm" | "dpi" | "printable_zone">,
  config: Pick<DesignConfig, "width_mm" | "height_mm">
): PrintCanvasDimensions {
  const trimWidthMm = config.width_mm;
  const trimHeightMm = config.height_mm;
  const bleedMm = product.bleed_mm;
  const safeMarginMm = product.printable_zone.safe_margin_mm ?? 3;

  const totalWidthMm = round2(trimWidthMm + bleedMm * 2);
  const totalHeightMm = round2(trimHeightMm + bleedMm * 2);
  const safeWidthMm = round2(Math.max(2, trimWidthMm - safeMarginMm * 2));
  const safeHeightMm = round2(Math.max(2, trimHeightMm - safeMarginMm * 2));

  return {
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    safeMarginMm,
    totalWidthMm,
    totalHeightMm,
    safeWidthMm,
    safeHeightMm,
    dpi: product.dpi,
    totalWidthPx: mmToPixels(totalWidthMm, product.dpi),
    totalHeightPx: mmToPixels(totalHeightMm, product.dpi),
    trimWidthPx: mmToPixels(trimWidthMm, product.dpi),
    trimHeightPx: mmToPixels(trimHeightMm, product.dpi),
  };
}

/**
 * Computes exact printable-zone bounds in millimeters on the full bleed canvas.
 * The safe printable zone is inset by `bleed_mm + safe_margin_mm` from each outer bleed edge.
 */
export function resolvePrintableZoneBounds(
  product: Pick<ProductRow, "bleed_mm" | "dpi" | "printable_zone">,
  config: Pick<DesignConfig, "width_mm" | "height_mm">
): PrintableZoneBoundsMm {
  const dims = computePrintCanvasDimensions(product, config);
  const insetMm = round2(dims.bleedMm + dims.safeMarginMm);

  const minXMm = insetMm;
  const minYMm = insetMm;
  const maxXMm = round2(minXMm + dims.safeWidthMm);
  const maxYMm = round2(minYMm + dims.safeHeightMm);

  return {
    totalWidthMm: dims.totalWidthMm,
    totalHeightMm: dims.totalHeightMm,
    trimLeftMm: dims.bleedMm,
    trimTopMm: dims.bleedMm,
    trimWidthMm: dims.trimWidthMm,
    trimHeightMm: dims.trimHeightMm,
    minXMm,
    minYMm,
    maxXMm,
    maxYMm,
    printableWidthMm: dims.safeWidthMm,
    printableHeightMm: dims.safeHeightMm,
    bleedMm: dims.bleedMm,
    safeMarginMm: dims.safeMarginMm,
    dpi: dims.dpi,
  };
}

/**
 * Computes the axis-aligned bounding box (AABB) half-extents of a rectangle
 * of size `(widthMm, heightMm)` rotated by `rotationDeg` around its center.
 */
export function computeRotatedBoundingBoxMm(
  widthMm: number,
  heightMm: number,
  rotationDeg = 0
): { aabbWidthMm: number; aabbHeightMm: number } {
  const rad = ((rotationDeg % 360) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  const aabbWidthMm = widthMm * cos + heightMm * sin;
  const aabbHeightMm = widthMm * sin + heightMm * cos;

  return {
    aabbWidthMm,
    aabbHeightMm,
  };
}

/**
 * Enforces strict printable-zone clamping on any canvas element (text or uploaded artwork).
 * - Clamps `widthMm` and `heightMm` (accounting for `rotationDeg`) so the rotated bounding box
 *   never exceeds `printableWidthMm` or `printableHeightMm` (and is at least `minElementSizeMm`).
 * - Clamps `xMm` and `yMm` so every corner of the element stays strictly inside `[minXMm, maxXMm]`
 *   and `[minYMm, maxYMm]`.
 */
export function clampElementToPrintableZone<
  T extends Pick<
    DesignerCanvasElement,
    "xMm" | "yMm" | "widthMm" | "heightMm" | "rotationDeg"
  >,
>(
  element: T,
  bounds: PrintableZoneBoundsMm,
  minElementSizeMm = 4
): ClampedElementResult<T> {
  const clampedAxes: ("x" | "y" | "width" | "height")[] = [];

  const rotationDeg = Number.isFinite(element.rotationDeg)
    ? element.rotationDeg
    : 0;

  const effectiveMinSize = Math.min(
    minElementSizeMm,
    bounds.printableWidthMm,
    bounds.printableHeightMm
  );

  let widthMm = Number.isFinite(element.widthMm)
    ? element.widthMm
    : effectiveMinSize;
  let heightMm = Number.isFinite(element.heightMm)
    ? element.heightMm
    : effectiveMinSize;

  if (widthMm < effectiveMinSize) {
    widthMm = effectiveMinSize;
    clampedAxes.push("width");
  }
  if (heightMm < effectiveMinSize) {
    heightMm = effectiveMinSize;
    clampedAxes.push("height");
  }

  // First clamp unrotated width/height to printable zone dimensions
  if (widthMm > bounds.printableWidthMm) {
    widthMm = bounds.printableWidthMm;
    if (!clampedAxes.includes("width")) clampedAxes.push("width");
  }
  if (heightMm > bounds.printableHeightMm) {
    heightMm = bounds.printableHeightMm;
    if (!clampedAxes.includes("height")) clampedAxes.push("height");
  }

  // Next check if rotation causes the rotated AABB to exceed printableWidthMm or printableHeightMm
  const initialAabb = computeRotatedBoundingBoxMm(
    widthMm,
    heightMm,
    rotationDeg
  );
  if (
    initialAabb.aabbWidthMm > bounds.printableWidthMm + 0.001 ||
    initialAabb.aabbHeightMm > bounds.printableHeightMm + 0.001
  ) {
    const scaleX = bounds.printableWidthMm / initialAabb.aabbWidthMm;
    const scaleY = bounds.printableHeightMm / initialAabb.aabbHeightMm;
    const scaleFactor = Math.min(scaleX, scaleY);

    widthMm = Math.max(effectiveMinSize, round2(widthMm * scaleFactor));
    heightMm = Math.max(effectiveMinSize, round2(heightMm * scaleFactor));

    if (!clampedAxes.includes("width")) clampedAxes.push("width");
    if (!clampedAxes.includes("height")) clampedAxes.push("height");
  }

  widthMm = round2(widthMm);
  heightMm = round2(heightMm);

  // Compute rotated AABB overhang relative to the unrotated top-left (xMm, yMm) and (widthMm, heightMm)
  const finalAabb = computeRotatedBoundingBoxMm(widthMm, heightMm, rotationDeg);
  const overhangX = Math.max(0, (finalAabb.aabbWidthMm - widthMm) / 2);
  const overhangY = Math.max(0, (finalAabb.aabbHeightMm - heightMm) / 2);

  const allowedMinX = round2(bounds.minXMm + overhangX);
  const allowedMaxX = round2(
    Math.max(allowedMinX, bounds.maxXMm - widthMm - overhangX)
  );
  const allowedMinY = round2(bounds.minYMm + overhangY);
  const allowedMaxY = round2(
    Math.max(allowedMinY, bounds.maxYMm - heightMm - overhangY)
  );

  let xMm = Number.isFinite(element.xMm) ? element.xMm : allowedMinX;
  let yMm = Number.isFinite(element.yMm) ? element.yMm : allowedMinY;

  if (xMm < allowedMinX) {
    xMm = allowedMinX;
    clampedAxes.push("x");
  } else if (xMm > allowedMaxX) {
    xMm = allowedMaxX;
    clampedAxes.push("x");
  }

  if (yMm < allowedMinY) {
    yMm = allowedMinY;
    clampedAxes.push("y");
  } else if (yMm > allowedMaxY) {
    yMm = allowedMaxY;
    clampedAxes.push("y");
  }

  xMm = round2(xMm);
  yMm = round2(yMm);

  return {
    element: {
      ...element,
      xMm,
      yMm,
      widthMm,
      heightMm,
      rotationDeg,
    },
    wasClamped: clampedAxes.length > 0,
    clampedAxes,
  };
}

/**
 * Clamps an entire array of designer canvas elements to the product's printable zone.
 */
export function clampAllElementsToPrintableZone(
  elements: readonly DesignerCanvasElement[],
  bounds: PrintableZoneBoundsMm
): {
  elements: DesignerCanvasElement[];
  anyClamped: boolean;
} {
  let anyClamped = false;
  const clamped = elements.map((el) => {
    const res = clampElementToPrintableZone(el, bounds);
    if (res.wasClamped) {
      anyClamped = true;
    }
    return res.element;
  });

  return {
    elements: clamped,
    anyClamped,
  };
}

/**
 * Validates uploaded logo/artwork files strictly against supported formats (`PDF`, `SVG`, `AI`, `PNG`)
 * and maximum file size (`25 MB` default).
 */
export function validateArtworkUploadFile(
  input: ArtworkFileValidationInput
): ArtworkFileValidationResult {
  const trimmedName = (input.fileName ?? "").trim();
  if (!trimmedName) {
    return {
      ok: false,
      code: "EMPTY_FILENAME",
      message: "Uploaded artwork file must have a valid filename.",
    };
  }

  const maxBytes = input.maxSizeBytes ?? MAX_ARTWORK_FILE_SIZE_BYTES;
  if (
    typeof input.sizeBytes !== "number" ||
    !Number.isFinite(input.sizeBytes) ||
    input.sizeBytes <= 0
  ) {
    return {
      ok: false,
      code: "INVALID_FILE_SIZE",
      message: "Artwork file size must be greater than 0 bytes.",
    };
  }

  if (input.sizeBytes > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `Artwork file exceeds maximum allowed size of ${maxMb} MB.`,
    };
  }

  const lastDotIdx = trimmedName.lastIndexOf(".");
  const ext =
    lastDotIdx >= 0 ? trimmedName.slice(lastDotIdx + 1).toLowerCase() : "";

  const mime = (input.mimeType ?? "").toLowerCase();

  let format: SupportedArtworkFormat | null = null;
  if (ext === "pdf" || mime === "application/pdf") {
    format = "PDF";
  } else if (ext === "svg" || mime === "image/svg+xml") {
    format = "SVG";
  } else if (
    ext === "ai" ||
    mime === "application/postscript" ||
    mime === "application/illustrator"
  ) {
    format = "AI";
  } else if (ext === "png" || mime === "image/png") {
    format = "PNG";
  }

  if (!format) {
    return {
      ok: false,
      code: "UNSUPPORTED_FORMAT",
      message: `Unsupported file format '${ext || mime || "unknown"}'. Allowed formats: PDF, SVG, AI, PNG.`,
    };
  }

  return {
    ok: true,
    format,
    normalizedExtension: `.${format.toLowerCase()}`,
    sizeBytes: input.sizeBytes,
  };
}

export function isRenderableArtworkUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("data:image/")) return true;
  if (trimmed.startsWith("blob:")) return true;
  if (
    (trimmed.startsWith("https://") || trimmed.startsWith("http://")) &&
    !trimmed.startsWith("https://storage.webtoprint.local/")
  ) {
    return true;
  }
  return false;
}

export interface NormalizedSvgResult {
  normalizedSvg: string;
  dataUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
}

function parseSvgLengthAttr(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("%")) return null;
  const match = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(px|pt|mm|cm|in)?$/i);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = (match[2] ?? "px").toLowerCase();
  switch (unit) {
    case "pt":
      return val * (96 / 72);
    case "mm":
      return (val / MM_PER_INCH) * 96;
    case "cm":
      return (val * 10 / MM_PER_INCH) * 96;
    case "in":
      return val * 96;
    default:
      return val;
  }
}

/**
 * Normalizes uploaded SVG markup so missing `viewBox`, `width="0"`, `height="0"`,
 * or percentage dimensions never collapse to `0x0` when rendered inside `<image>`.
 */
export function normalizeSvgMarkup(svgText: string): NormalizedSvgResult {
  const trimmed = svgText.trim();
  const svgOpenMatch = trimmed.match(/<svg\b([^>]*)>/i);

  if (!svgOpenMatch) {
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" preserveAspectRatio="xMidYMid meet"></svg>`;
    const base64 =
      typeof Buffer !== "undefined"
        ? Buffer.from(fallbackSvg, "utf-8").toString("base64")
        : btoa(unescape(encodeURIComponent(fallbackSvg)));
    return {
      normalizedSvg: fallbackSvg,
      dataUrl: `data:image/svg+xml;base64,${base64}`,
      width: 100,
      height: 100,
      aspectRatio: 1,
    };
  }

  let attrs = svgOpenMatch[1];

  const readAttr = (name: string): string | undefined => {
    const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
    const m = attrs.match(re);
    return m ? (m[1] ?? m[2]) : undefined;
  };

  const setOrReplaceAttr = (name: string, value: string) => {
    const re = new RegExp(`\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "i");
    if (re.test(attrs)) {
      attrs = attrs.replace(re, `${name}="${value}"`);
    } else {
      attrs = `${attrs} ${name}="${value}"`;
    }
  };

  const rawViewBox = readAttr("viewBox");
  let vbParts: number[] | null = null;
  if (rawViewBox) {
    const parts = rawViewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      vbParts = parts;
    }
  }

  const parsedW = parseSvgLengthAttr(readAttr("width"));
  const parsedH = parseSvgLengthAttr(readAttr("height"));

  const finalW = round2(vbParts ? vbParts[2] : (parsedW ?? 100));
  const finalH = round2(vbParts ? vbParts[3] : (parsedH ?? 100));

  if (!vbParts) {
    setOrReplaceAttr("viewBox", `0 0 ${finalW} ${finalH}`);
  }
  if (!parsedW) {
    setOrReplaceAttr("width", String(finalW));
  }
  if (!parsedH) {
    setOrReplaceAttr("height", String(finalH));
  }
  if (!/\bxmlns\s*=/i.test(attrs)) {
    setOrReplaceAttr("xmlns", "http://www.w3.org/2000/svg");
  }
  if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
    setOrReplaceAttr("preserveAspectRatio", "xMidYMid meet");
  }

  const normalizedSvg = trimmed.replace(/<svg\b[^>]*>/i, `<svg${attrs}>`);
  const base64 =
    typeof Buffer !== "undefined"
      ? Buffer.from(normalizedSvg, "utf-8").toString("base64")
      : btoa(unescape(encodeURIComponent(normalizedSvg)));

  return {
    normalizedSvg,
    dataUrl: `data:image/svg+xml;base64,${base64}`,
    width: finalW,
    height: finalH,
    aspectRatio: finalH > 0 ? round2(finalW / finalH) : 1,
  };
}

/**
 * Computes proportional artwork dimensions in millimeters that fit inside the safe printable zone.
 */
export function computeFittedArtworkSizeMm(
  naturalWidth: number,
  naturalHeight: number,
  bounds: PrintableZoneBoundsMm,
  minElementSizeMm = 8
): { widthMm: number; heightMm: number } {
  const maxBoxW = Math.max(minElementSizeMm, bounds.printableWidthMm * 0.6);
  const maxBoxH = Math.max(minElementSizeMm, bounds.printableHeightMm * 0.55);

  const safeW = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : 100;
  const safeH = Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : 100;
  const ratio = safeW / safeH;

  let widthMm = maxBoxW;
  let heightMm = widthMm / ratio;

  if (heightMm > maxBoxH) {
    heightMm = maxBoxH;
    widthMm = heightMm * ratio;
  }

  return {
    widthMm: round2(Math.max(minElementSizeMm, Math.min(bounds.printableWidthMm, widthMm))),
    heightMm: round2(Math.max(minElementSizeMm, Math.min(bounds.printableHeightMm, heightMm))),
  };
}

/**
 * Generates an inline SVG data-URL proof preview snapshot representing the bleed boundary,
 * trim line, safe printable zone, and all clamped text/artwork layers.
 */
export function generateProofSvgDataUrl(params: {
  bounds: PrintableZoneBoundsMm;
  elements: readonly DesignerCanvasElement[];
  title?: string;
  backgroundColorHex?: string;
}): string {
  const {
    bounds,
    elements,
    title = "WEB-TO-PRINT PROOF SNAPSHOT",
    backgroundColorHex = "#FAF8F5",
  } = params;

  const { elements: clampedElements } = clampAllElementsToPrintableZone(
    elements,
    bounds
  );

  const escapeXml = (str: string) =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");

  const layerMarkup = clampedElements
    .map((el) => {
      const cx = round2(el.xMm + el.widthMm / 2);
      const cy = round2(el.yMm + el.heightMm / 2);
      const transform =
        el.rotationDeg !== 0
          ? ` transform="rotate(${el.rotationDeg} ${cx} ${cy})"`
          : "";

      if (el.kind === "text") {
        const fontSizeMm = round2(
          Math.min(el.heightMm * 0.72, ((el.fontSizePt ?? 24) * 25.4) / 72)
        );
        const fontStack = (() => {
          switch (el.fontFamily) {
            case "Oswald":
              return "'Oswald', Impact, 'Arial Narrow', sans-serif";
            case "JetBrains Mono":
              return "'JetBrains Mono', Consolas, monospace";
            case "Space Grotesk":
              return "'Space Grotesk', 'Trebuchet MS', sans-serif";
            case "Archivo Black":
              return "'Archivo Black', 'Arial Black', sans-serif";
            case "Inter":
            default:
              return "'Inter', Arial, sans-serif";
          }
        })();
        return `<g${transform}>
          <rect x="${el.xMm}" y="${el.yMm}" width="${el.widthMm}" height="${el.heightMm}" fill="none" stroke="#18181B" stroke-width="0.2" stroke-dasharray="1,1" />
          <text x="${cx}" y="${round2(cy + fontSizeMm * 0.35)}" text-anchor="middle" font-family="${escapeXml(fontStack)}" font-size="${fontSizeMm}" font-weight="${el.fontFamily === "Archivo Black" ? "400" : "bold"}" fill="${escapeXml(el.colorHex ?? "#18181B")}">${escapeXml(el.text ?? el.name)}</text>
        </g>`;
      }

      if (isRenderableArtworkUrl(el.artworkUrl)) {
        return `<g${transform}>
          <image href="${escapeXml(el.artworkUrl!)}" x="${el.xMm}" y="${el.yMm}" width="${el.widthMm}" height="${el.heightMm}" preserveAspectRatio="xMidYMid meet" />
        </g>`;
      }

      return `<g${transform}>
        <rect x="${el.xMm}" y="${el.yMm}" width="${el.widthMm}" height="${el.heightMm}" fill="#E4E0D8" stroke="#18181B" stroke-width="0.4" />
        <text x="${cx}" y="${round2(cy - 1.5)}" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="${round2(Math.max(2.4, Math.min(el.widthMm, el.heightMm) * 0.14))}" font-weight="bold" fill="#18181B">[${escapeXml(el.artworkFormat ?? "ART")}] ${escapeXml(el.artworkFileName ?? el.name)}</text>
        <text x="${cx}" y="${round2(cy + 3.2)}" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="${round2(Math.max(1.8, Math.min(el.widthMm, el.heightMm) * 0.09))}" fill="#52525B">PREVIEW FALLBACK</text>
      </g>`;
    })
    .join("\n");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bounds.totalWidthMm} ${bounds.totalHeightMm}" width="${bounds.totalWidthMm}mm" height="${bounds.totalHeightMm}mm">
    <title>${escapeXml(title)}</title>
    <!-- Full Bleed Area -->
    <rect x="0" y="0" width="${bounds.totalWidthMm}" height="${bounds.totalHeightMm}" fill="${escapeXml(backgroundColorHex)}" stroke="#DC2626" stroke-width="0.5" />
    <!-- Trim Line -->
    <rect x="${bounds.trimLeftMm}" y="${bounds.trimTopMm}" width="${bounds.trimWidthMm}" height="${bounds.trimHeightMm}" fill="none" stroke="#18181B" stroke-width="0.4" />
    <!-- Safe Printable Zone -->
    <rect x="${bounds.minXMm}" y="${bounds.minYMm}" width="${bounds.printableWidthMm}" height="${bounds.printableHeightMm}" fill="none" stroke="#059669" stroke-width="0.35" stroke-dasharray="2,1.5" />
    <!-- Clamped Artwork & Text Layers -->
    ${layerMarkup}
  </svg>`;

  const base64 =
    typeof Buffer !== "undefined"
      ? Buffer.from(svg, "utf-8").toString("base64")
      : btoa(unescape(encodeURIComponent(svg)));

  return `data:image/svg+xml;base64,${base64}`;
}

/**
 * Formats the production output directory naming convention:
 * `${orderNumber}_${division}_${YYYY-MM-DD}_Output` (or legacy compact date when `includeOutputSuffix` is false).
 */
export function buildProductionOutputManifest(params: {
  orderNumber: string;
  division: ProductDivision;
  product: Pick<ProductRow, "bleed_mm" | "dpi" | "printable_zone">;
  config: DesignConfig;
  dateStamp?: string;
  includeOutputSuffix?: boolean;
}): ProductionOutputManifest {
  const defaultDate = new Date().toISOString().slice(0, 10);
  const dateStamp =
    params.dateStamp ??
    (params.includeOutputSuffix
      ? defaultDate
      : defaultDate.replace(/-/g, ""));
  const safeOrderNumber = params.orderNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
  const suffix = params.includeOutputSuffix ? "_Output" : "";
  const outputDirName = `${safeOrderNumber}_${params.division}_${dateStamp}${suffix}`;
  const baseDir = `/production/${outputDirName}`;

  const dimensions = computePrintCanvasDimensions(params.product, params.config);

  const batchFiles: ProductionBatchFile[] = [];

  if (params.config.variable_data?.enabled) {
    const startNum = params.config.variable_data.start_number ?? 1;
    const endNum =
      params.config.variable_data.end_number ??
      startNum + params.config.quantity - 1;
    batchFiles.push({
      type: "csv",
      filename: `variable_data_${startNum}_${endNum}.csv`,
      path: `${baseDir}/variable_data_${startNum}_${endNum}.csv`,
    });
  }

  if (params.division === "laser_cut" || params.division === "trophies") {
    batchFiles.push({
      type: "dxf",
      filename: "laser_cut_contour_paths.dxf",
      path: `${baseDir}/laser_cut_contour_paths.dxf`,
    });
  }

  batchFiles.push({
    type: "zip",
    filename: "production_bundle.zip",
    path: `${baseDir}/production_bundle.zip`,
  });

  return {
    outputDirName,
    pdfPath: `${baseDir}/press_ready_${params.product.dpi}dpi.pdf`,
    pngPath: `${baseDir}/proof_preview_${params.product.dpi}dpi.png`,
    csvZipOrFiles: batchFiles,
    dimensions,
  };
}
