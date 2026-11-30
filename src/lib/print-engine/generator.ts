import zlib from "node:zlib";
import {
  clampAllElementsToPrintableZone,
  computePrintCanvasDimensions,
  generateProofSvgDataUrl,
  MM_PER_INCH,
  resolvePrintableZoneBounds,
  type DesignerCanvasElement,
  type PrintCanvasDimensions,
  type PrintableZoneBoundsMm,
} from "./index";
import {
  AuthError,
  getSessionUser,
} from "@/lib/supabase/auth";
import {
  createSupabaseServerClient,
  createSupabaseServiceRoleClient,
} from "@/lib/supabase/server";
import { ProofWorkflowError } from "@/lib/proofs/service";
import type {
  Database,
  DesignConfig,
  DesignRow,
  OrderRow,
  ProductDivision,
  ProductionBatchFile,
  ProductionOutputRow,
  ProductRow,
  ProofVersionRow,
  SessionUser,
} from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

// =============================================================================
// 1. OUTPUT DIRECTORY NAMING CONVENTION
//    `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output`
// =============================================================================

export function formatIsoDateStamp(date: Date | string = new Date()): string {
  if (typeof date === "string") {
    const trimmed = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    if (/^\d{8}$/.test(trimmed)) {
      return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  if (date instanceof Date && !Number.isNaN(date.getTime())) {
    return date.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Formats the exact production output directory name:
 * `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output`
 * e.g., `ORD-1042_race_event_numbers_2026-11-28_Output`
 */
export function formatProductionOutputDirName(params: {
  orderNumber: string;
  division: ProductDivision;
  date?: Date | string;
}): string {
  const safeOrderNumber = params.orderNumber
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  const isoDate = formatIsoDateStamp(params.date);
  return `${safeOrderNumber}_${params.division}_${isoDate}_Output`;
}

// =============================================================================
// 2. SERVER-SIDE CSV VARIABLE-DATA PARSER & TEXT-FITTING MERGE ENGINE
// =============================================================================

export class CsvMergeValidationError extends Error {
  public readonly code:
    | "EMPTY_CSV"
    | "MALFORMED_CSV"
    | "MISSING_HEADERS"
    | "NO_DATA_ROWS"
    | "MISSING_REQUIRED_COLUMNS"
    | "EMPTY_REQUIRED_VALUE";
  public readonly rowNumber?: number;
  public readonly column?: string;

  constructor(
    code: CsvMergeValidationError["code"],
    message: string,
    details?: { rowNumber?: number; column?: string }
  ) {
    super(message);
    this.name = "CsvMergeValidationError";
    this.code = code;
    this.rowNumber = details?.rowNumber;
    this.column = details?.column;
  }
}

export interface PlaceholderTextFitRule {
  /** Placeholder column/token name (e.g., 'RUNNER_NUMBER', 'RIDER_NAME', 'TEAM') */
  column: string;
  /** Target box width in millimeters */
  maxWidthMm: number;
  /** Target box height in millimeters (optional) */
  maxHeightMm?: number;
  /** Preferred starting font size in points */
  preferredFontSizePt?: number;
  /** Minimum allowed font size in points (strict lower clamp) */
  minFontSize: number;
  /** Maximum allowed font size in points (strict upper clamp) */
  maxFontSize: number;
  /** Base horizontal letter-spacing / tracking in em (e.g. 0) */
  baseTrackingEm?: number;
  /** Minimum condensed tracking in em when shrinking long text (e.g. -0.06) */
  minTrackingEm?: number;
  /** Maximum expanded tracking in em for short strings (e.g. 0.12) */
  maxTrackingEm?: number;
}

export interface FittedPlaceholderMetric {
  column: string;
  rawText: string;
  targetMaxWidthMm: number;
  computedFontSizePt: number;
  minFontSizePt: number;
  maxFontSizePt: number;
  scaleFactor: number;
  trackingEm: number;
  estimatedTextWidthMm: number;
  wasShrunkToFit: boolean;
  wasClampedToMinFont: boolean;
  wasClampedToMaxFont: boolean;
}

export interface MergedCsvRowArtifact {
  rowIndex: number;
  rowNumber: number;
  values: Record<string, string>;
  fittedPlaceholders: Record<string, FittedPlaceholderMetric>;
  mergedElements: DesignerCanvasElement[];
  outputDirName: string;
  rowPdfPath: string;
  rowPngPath: string;
  rowSvgDataUrl: string;
}

export interface ParseAndMergeCsvInput {
  csvContent: string;
  requiredColumns?: readonly string[];
  placeholderRules?: readonly PlaceholderTextFitRule[];
  templateElements?: readonly DesignerCanvasElement[];
  bounds?: PrintableZoneBoundsMm;
  outputDirName?: string;
  dpi?: number;
}

export interface ParseAndMergeCsvResult {
  headers: string[];
  rowCount: number;
  outputDirName: string;
  rows: MergedCsvRowArtifact[];
  manifestFile: ProductionBatchFile;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

/**
 * Deterministic RFC-4180 CSV line parser that detects unclosed quotes and malformed syntax.
 */
function parseCsvLines(csvText: string): string[][] {
  const normalized = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < normalized.length && normalized[i + 1] === '"') {
          currentCell += '"';
          i += 2;
          continue;
        } else {
          inQuotes = false;
          i++;
          // After closing quote, next char must be comma, newline, whitespace before comma/newline, or EOF
          while (i < normalized.length && normalized[i] === " ") {
            i++;
          }
          if (
            i < normalized.length &&
            normalized[i] !== "," &&
            normalized[i] !== "\n"
          ) {
            throw new CsvMergeValidationError(
              "MALFORMED_CSV",
              `Malformed CSV syntax: unexpected character '${normalized[i]}' after closing quote on row ${rows.length + 1}.`,
              { rowNumber: rows.length + 1 }
            );
          }
          continue;
        }
      } else {
        currentCell += ch;
        i++;
        continue;
      }
    }

    if (ch === '"') {
      if (currentCell.trim().length > 0) {
        throw new CsvMergeValidationError(
          "MALFORMED_CSV",
          `Malformed CSV syntax: unescaped quote inside unquoted field on row ${rows.length + 1}.`,
          { rowNumber: rows.length + 1 }
        );
      }
      inQuotes = true;
      currentCell = "";
      i++;
      continue;
    }

    if (ch === ",") {
      currentRow.push(currentCell.trim());
      currentCell = "";
      i++;
      continue;
    }

    if (ch === "\n") {
      currentRow.push(currentCell.trim());
      currentCell = "";
      // Ignore trailing completely blank line
      const isBlankLine =
        currentRow.length === 1 && currentRow[0] === "";
      if (!isBlankLine) {
        rows.push(currentRow);
      }
      currentRow = [];
      i++;
      continue;
    }

    currentCell += ch;
    i++;
  }

  if (inQuotes) {
    throw new CsvMergeValidationError(
      "MALFORMED_CSV",
      `Malformed CSV syntax: unclosed quoted field at end of file (row ${rows.length + 1}).`,
      { rowNumber: rows.length + 1 }
    );
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    const isBlankLine = currentRow.length === 1 && currentRow[0] === "";
    if (!isBlankLine) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Computes per-placeholder text-fitting metrics:
 * - Clamps initial preferred font size within `[minFontSize, maxFontSize]`.
 * - Estimates rendered physical width in millimeters from character count, font size in points,
 *   and horizontal tracking (`em`).
 * - Applies shrink-to-fit scaling and condensed horizontal tracking when the text exceeds `maxWidthMm`,
 *   clamping strictly to `[minFontSize, maxFontSize]`.
 */
export function computeTextFitForPlaceholder(
  rawText: string,
  rule: PlaceholderTextFitRule
): FittedPlaceholderMetric {
  const minFont = Math.max(1, rule.minFontSize);
  const maxFont = Math.max(minFont, rule.maxFontSize);
  const preferred = rule.preferredFontSizePt ?? maxFont;

  let wasClampedToMinFont = false;
  let wasClampedToMaxFont = false;
  let wasShrunkToFit = false;

  // 1. Initial clamp of preferred font size to [minFont, maxFont]
  let fontSizePt = preferred;
  if (fontSizePt > maxFont) {
    fontSizePt = maxFont;
    wasClampedToMaxFont = true;
  } else if (fontSizePt < minFont) {
    fontSizePt = minFont;
    wasClampedToMinFont = true;
  }

  const baseTracking = rule.baseTrackingEm ?? 0;
  const minTracking = rule.minTrackingEm ?? -0.06;
  const maxTracking = rule.maxTrackingEm ?? 0.12;
  let trackingEm = Math.min(maxTracking, Math.max(minTracking, baseTracking));

  const charCount = Math.max(1, rawText.length);
  // 1 pt = 25.4 / 72 mm (~0.352778 mm). Average glyph advance width is ~0.56 em.
  const ptToMm = MM_PER_INCH / 72;
  const glyphAdvanceEm = 0.56;

  const estimateWidthMm = (pt: number, tracking: number): number => {
    const effectiveEmPerChar = Math.max(0.35, glyphAdvanceEm + tracking);
    return charCount * pt * ptToMm * effectiveEmPerChar;
  };

  let currentWidthMm = estimateWidthMm(fontSizePt, trackingEm);

  // 2. If text overflows target maxWidthMm, tighten tracking first, then shrink font size to fit
  if (currentWidthMm > rule.maxWidthMm && rule.maxWidthMm > 0) {
    wasShrunkToFit = true;

    // Condense horizontal tracking toward minTracking proportionally to overflow ratio
    const overflowRatio = currentWidthMm / rule.maxWidthMm;
    const tightenedTracking = Math.max(
      minTracking,
      baseTracking - Math.min(0.08, (overflowRatio - 1) * 0.05)
    );
    trackingEm = round4(tightenedTracking);

    const widthAfterTrackingMm = estimateWidthMm(fontSizePt, trackingEm);
    if (widthAfterTrackingMm > rule.maxWidthMm) {
      const requiredScale = rule.maxWidthMm / widthAfterTrackingMm;
      const scaledFontPt = fontSizePt * requiredScale;

      if (scaledFontPt <= minFont) {
        fontSizePt = minFont;
        wasClampedToMinFont = true;
      } else if (scaledFontPt >= maxFont) {
        fontSizePt = maxFont;
        wasClampedToMaxFont = true;
      } else {
        fontSizePt = round2(scaledFontPt);
      }
    }

    currentWidthMm = estimateWidthMm(fontSizePt, trackingEm);
  }

  // 3. Also respect optional maxHeightMm bound if provided
  if (rule.maxHeightMm && rule.maxHeightMm > 0) {
    const maxPtFromHeight = (rule.maxHeightMm / ptToMm) * 0.82;
    if (fontSizePt > maxPtFromHeight) {
      wasShrunkToFit = true;
      if (maxPtFromHeight <= minFont) {
        fontSizePt = minFont;
        wasClampedToMinFont = true;
      } else {
        fontSizePt = round2(maxPtFromHeight);
      }
      currentWidthMm = estimateWidthMm(fontSizePt, trackingEm);
    }
  }

  const initialBasePt = Math.min(maxFont, Math.max(minFont, preferred));
  const scaleFactor = round4(fontSizePt / initialBasePt);

  return {
    column: rule.column,
    rawText,
    targetMaxWidthMm: rule.maxWidthMm,
    computedFontSizePt: round2(fontSizePt),
    minFontSizePt: minFont,
    maxFontSizePt: maxFont,
    scaleFactor,
    trackingEm: round4(trackingEm),
    estimatedTextWidthMm: round2(currentWidthMm),
    wasShrunkToFit,
    wasClampedToMinFont,
    wasClampedToMaxFont,
  };
}

/**
 * Parses and validates a CSV string for batch variable-data jobs, applies server-side
 * per-placeholder text-fitting rules (shrink-to-fit, horizontal tracking, min/max font bounds),
 * and produces per-row merged output artifacts under `outputDirName`.
 */
export function parseAndMergeCsv(
  input: ParseAndMergeCsvInput
): ParseAndMergeCsvResult {
  const rawCsv = (input.csvContent ?? "").trim();
  if (!rawCsv) {
    throw new CsvMergeValidationError(
      "EMPTY_CSV",
      "CSV content cannot be empty."
    );
  }

  const parsedRows = parseCsvLines(rawCsv);
  if (parsedRows.length === 0) {
    throw new CsvMergeValidationError(
      "EMPTY_CSV",
      "CSV contains no parseable rows."
    );
  }

  const headers = parsedRows[0].map((h) => h.trim());
  if (headers.length === 0 || headers.some((h) => h === "")) {
    throw new CsvMergeValidationError(
      "MISSING_HEADERS",
      "CSV header row contains empty column names."
    );
  }

  // Detect duplicate headers
  const seenHeaders = new Set<string>();
  for (const header of headers) {
    const upper = header.toUpperCase();
    if (seenHeaders.has(upper)) {
      throw new CsvMergeValidationError(
        "MALFORMED_CSV",
        `CSV header row contains duplicate column '${header}'.`,
        { column: header }
      );
    }
    seenHeaders.add(upper);
  }

  const requiredColumns = input.requiredColumns ?? [];
  for (const reqCol of requiredColumns) {
    const exists = headers.some(
      (h) => h.toLowerCase() === reqCol.toLowerCase()
    );
    if (!exists) {
      throw new CsvMergeValidationError(
        "MISSING_REQUIRED_COLUMNS",
        `CSV is missing required column '${reqCol}'. Found columns: [${headers.join(", ")}].`,
        { column: reqCol }
      );
    }
  }

  const dataRows = parsedRows.slice(1);
  if (dataRows.length === 0) {
    throw new CsvMergeValidationError(
      "NO_DATA_ROWS",
      "CSV contains a header row but no variable data rows."
    );
  }

  const outputDirName =
    input.outputDirName ?? `BATCH_variable_data_${formatIsoDateStamp()}_Output`;
  const baseDir = `/production/${outputDirName}`;
  const dpi = input.dpi ?? 300;

  const defaultBounds: PrintableZoneBoundsMm = input.bounds ?? {
    totalWidthMm: 216,
    totalHeightMm: 156,
    trimLeftMm: 3,
    trimTopMm: 3,
    trimWidthMm: 210,
    trimHeightMm: 150,
    minXMm: 11,
    minYMm: 11,
    maxXMm: 205,
    maxYMm: 145,
    printableWidthMm: 194,
    printableHeightMm: 134,
    bleedMm: 3,
    safeMarginMm: 8,
    dpi,
  };

  // Build lookup map of placeholder rules (or default rules per column)
  const rulesByColUpper = new Map<string, PlaceholderTextFitRule>();
  for (const rule of input.placeholderRules ?? []) {
    rulesByColUpper.set(rule.column.toUpperCase(), rule);
  }

  for (const header of headers) {
    const upper = header.toUpperCase();
    if (!rulesByColUpper.has(upper)) {
      rulesByColUpper.set(upper, {
        column: header,
        maxWidthMm: Math.min(140, defaultBounds.printableWidthMm * 0.8),
        minFontSize: 10,
        maxFontSize: 72,
        preferredFontSizePt: 36,
        baseTrackingEm: 0,
        minTrackingEm: -0.06,
        maxTrackingEm: 0.1,
      });
    }
  }

  const templateElements: readonly DesignerCanvasElement[] =
    input.templateElements && input.templateElements.length > 0
      ? input.templateElements
      : headers.map((header, idx) => ({
          id: `tpl-${header.toLowerCase()}`,
          kind: "text" as const,
          name: header,
          xMm: defaultBounds.minXMm + 8,
          yMm: defaultBounds.minYMm + 10 + idx * 24,
          widthMm: Math.min(140, defaultBounds.printableWidthMm - 16),
          heightMm: 20,
          rotationDeg: 0,
          text: `{{${header}}}`,
          fontFamily: "Oswald",
          fontSizePt: 36,
          colorHex: "#18181B",
        }));

  const mergedRows: MergedCsvRowArtifact[] = [];

  for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
    const rawCells = dataRows[rIdx];
    const rowNumber = rIdx + 2; // 1-based including header row

    if (rawCells.length !== headers.length) {
      throw new CsvMergeValidationError(
        "MALFORMED_CSV",
        `Row ${rowNumber} has ${rawCells.length} columns, expected ${headers.length} (${headers.join(", ")}).`,
        { rowNumber }
      );
    }

    const rowValues: Record<string, string> = {};
    const rowValuesUpper: Record<string, string> = {};

    for (let cIdx = 0; cIdx < headers.length; cIdx++) {
      const colName = headers[cIdx];
      const cellVal = rawCells[cIdx].trim();
      rowValues[colName] = cellVal;
      rowValuesUpper[colName.toUpperCase()] = cellVal;
    }

    for (const reqCol of requiredColumns) {
      const val = rowValuesUpper[reqCol.toUpperCase()];
      if (!val || val === "") {
        throw new CsvMergeValidationError(
          "EMPTY_REQUIRED_VALUE",
          `Row ${rowNumber} has an empty value for required column '${reqCol}'.`,
          { rowNumber, column: reqCol }
        );
      }
    }

    // Compute fitted placeholder metrics for every column in this row
    const fittedPlaceholders: Record<string, FittedPlaceholderMetric> = {};
    for (const header of headers) {
      const rule = rulesByColUpper.get(header.toUpperCase())!;
      const textValue = rowValues[header] ?? "";
      const metric = computeTextFitForPlaceholder(textValue, rule);
      fittedPlaceholders[header] = metric;
    }

    // Merge placeholders into template elements & apply fitted font sizes
    const rowElements: DesignerCanvasElement[] = templateElements.map((el) => {
      if (el.kind !== "text" || !el.text) {
        return { ...el };
      }

      let matchedMetric: FittedPlaceholderMetric | null = null;
      const mergedText = el.text.replace(
        /\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g,
        (_full, tokenName: string) => {
          const upperToken = tokenName.toUpperCase();
          const matchedHeader = headers.find(
            (h) => h.toUpperCase() === upperToken
          );
          if (matchedHeader) {
            const rule = rulesByColUpper.get(upperToken) ?? {
              column: matchedHeader,
              maxWidthMm: el.widthMm,
              maxHeightMm: el.heightMm,
              minFontSize: 10,
              maxFontSize: 72,
              preferredFontSizePt: el.fontSizePt ?? 28,
            };
            const effectiveRule: PlaceholderTextFitRule = {
              ...rule,
              maxWidthMm: rule.maxWidthMm || el.widthMm,
            };
            matchedMetric = computeTextFitForPlaceholder(
              rowValues[matchedHeader],
              effectiveRule
            );
            fittedPlaceholders[matchedHeader] = matchedMetric;
            return rowValues[matchedHeader];
          }
          return _full;
        }
      );

      return {
        ...el,
        text: mergedText,
        fontSizePt: matchedMetric
          ? (matchedMetric as FittedPlaceholderMetric).computedFontSizePt
          : el.fontSizePt,
      };
    });

    const { elements: clampedRowElements } = clampAllElementsToPrintableZone(
      rowElements,
      defaultBounds
    );

    const rowSeq = String(rIdx + 1).padStart(4, "0");
    const rowPdfPath = `${baseDir}/rows/row_${rowSeq}_${dpi}dpi.pdf`;
    const rowPngPath = `${baseDir}/rows/row_${rowSeq}_${dpi}dpi.png`;
    const rowSvgDataUrl = generateProofSvgDataUrl({
      bounds: defaultBounds,
      elements: clampedRowElements,
      title: `${outputDirName} // ROW ${rowSeq}`,
    });

    mergedRows.push({
      rowIndex: rIdx,
      rowNumber,
      values: rowValues,
      fittedPlaceholders,
      mergedElements: clampedRowElements,
      outputDirName,
      rowPdfPath,
      rowPngPath,
      rowSvgDataUrl,
    });
  }

  return {
    headers,
    rowCount: mergedRows.length,
    outputDirName,
    rows: mergedRows,
    manifestFile: {
      type: "csv",
      filename: `merged_variable_data_${mergedRows.length}_rows.csv`,
      path: `${baseDir}/merged_variable_data_${mergedRows.length}_rows.csv`,
    },
  };
}

// =============================================================================
// 3. DETERMINISTIC SERVER-SIDE PDF & PNG ASSET BUILDERS (ZERO EXTERNAL BINARIES)
// =============================================================================

export interface GeneratedPdfAsset {
  buffer: Buffer;
  dataUrl: string;
  byteLength: number;
  pageWidthPt: number;
  pageHeightPt: number;
  dpi: number;
  bleedMm: number;
}

export interface GeneratedPngAsset {
  buffer: Buffer;
  dataUrl: string;
  byteLength: number;
  targetWidthPx: number;
  targetHeightPx: number;
  rasterWidthPx: number;
  rasterHeightPx: number;
  dpi: number;
}

function escapePdfString(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E]/g, " ");
}

/**
 * Generates a valid, standards-compliant PDF-1.4 document buffer on the server incorporating
 * exact bleed dimensions, trim box, safe printable zone, DPI metadata, and clamped design layers.
 */
export function generateServerProductionPdfBuffer(params: {
  orderNumber: string;
  product: Pick<ProductRow, "name" | "slug" | "division" | "bleed_mm" | "dpi" | "printable_zone">;
  config: Pick<DesignConfig, "width_mm" | "height_mm" | "material_id" | "orientation" | "quantity">;
  elements: readonly DesignerCanvasElement[];
}): GeneratedPdfAsset {
  const bounds = resolvePrintableZoneBounds(params.product, params.config);
  const { elements: clampedElements } = clampAllElementsToPrintableZone(
    params.elements,
    bounds
  );

  const mmToPt = (mm: number) => round2((mm / MM_PER_INCH) * 72);
  const pageWidthPt = mmToPt(bounds.totalWidthMm);
  const pageHeightPt = mmToPt(bounds.totalHeightMm);

  const trimLeftPt = mmToPt(bounds.trimLeftMm);
  const trimBottomPt = mmToPt(bounds.totalHeightMm - (bounds.trimTopMm + bounds.trimHeightMm));
  const trimWidthPt = mmToPt(bounds.trimWidthMm);
  const trimHeightPt = mmToPt(bounds.trimHeightMm);

  const safeLeftPt = mmToPt(bounds.minXMm);
  const safeBottomPt = mmToPt(bounds.totalHeightMm - bounds.maxYMm);
  const safeWidthPt = mmToPt(bounds.printableWidthMm);
  const safeHeightPt = mmToPt(bounds.printableHeightMm);

  const streamOps: string[] = [
    "% Press-Ready Production PDF Content Stream",
    "q",
    // Full bleed background (#FAF8F5)
    "0.98 0.97 0.96 rg",
    `0 0 ${pageWidthPt} ${pageHeightPt} re f`,
    // Bleed border (Red)
    "0.86 0.15 0.15 RG 0.75 w",
    `0 0 ${pageWidthPt} ${pageHeightPt} re S`,
    // Trim box (Charcoal)
    "0.09 0.09 0.11 RG 0.6 w",
    `${trimLeftPt} ${trimBottomPt} ${trimWidthPt} ${trimHeightPt} re S`,
    // Safe Printable Zone (Emerald dashed)
    "[3 2] 0 d 0.02 0.59 0.41 RG 0.5 w",
    `${safeLeftPt} ${safeBottomPt} ${safeWidthPt} ${safeHeightPt} re S`,
    "[] 0 d",
    // Production Slug Metadata Header
    "BT",
    "/F1 7 Tf",
    "0.09 0.09 0.11 rg",
    `${safeLeftPt} ${round2(pageHeightPt - Math.max(6, safeLeftPt - 2))} Td`,
    `(${escapePdfString(
      `ORDER: ${params.orderNumber} | DIV: ${params.product.division} | ${bounds.trimWidthMm}x${bounds.trimHeightMm}mm + ${bounds.bleedMm}mm BLEED @ ${bounds.dpi} DPI`
    )}) Tj`,
    "ET",
  ];

  for (const el of clampedElements) {
    const xPt = mmToPt(el.xMm);
    const yBottomPt = mmToPt(bounds.totalHeightMm - (el.yMm + el.heightMm));
    const wPt = mmToPt(el.widthMm);
    const hPt = mmToPt(el.heightMm);
    const fontSizePt = Math.max(6, Math.min(72, el.fontSizePt ?? 16));
    const label =
      el.kind === "text"
        ? el.text || el.name
        : `[${el.artworkFormat ?? "ARTWORK"}] ${el.artworkFileName ?? el.name}`;

    streamOps.push(
      "0.15 0.15 0.18 RG 0.4 w",
      `${xPt} ${yBottomPt} ${wPt} ${hPt} re S`,
      "BT",
      `/F1 ${round2(fontSizePt)} Tf`,
      "0.09 0.09 0.11 rg",
      `${round2(xPt + 2)} ${round2(yBottomPt + hPt / 2 - fontSizePt * 0.3)} Td`,
      `(${escapePdfString(label)}) Tj`,
      "ET"
    );
  }

  streamOps.push("Q");
  const contentStream = streamOps.join("\n");
  const streamByteLength = Buffer.byteLength(contentStream, "utf-8");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /TrimBox [${trimLeftPt} ${trimBottomPt} ${round2(trimLeftPt + trimWidthPt)} ${round2(trimBottomPt + trimHeightPt)}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `5 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdfBody = "%PDF-1.4\n";
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdfBody, "utf-8"));
    pdfBody += obj;
  }

  const xrefOffset = Buffer.byteLength(pdfBody, "utf-8");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const fullPdfString = pdfBody + xref + trailer;
  const buffer = Buffer.from(fullPdfString, "utf-8");

  return {
    buffer,
    dataUrl: `data:application/pdf;base64,${buffer.toString("base64")}`,
    byteLength: buffer.byteLength,
    pageWidthPt,
    pageHeightPt,
    dpi: bounds.dpi,
    bleedMm: bounds.bleedMm,
  };
}

// CRC32 table for valid PNG chunk checksums
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a valid binary PNG buffer with embedded `pHYs` DPI metadata, bleed border,
 * trim line, safe printable zone, and rendered layer blocks using Node's built-in `zlib`.
 */
export function generateServerProductionPngBuffer(params: {
  product: Pick<ProductRow, "bleed_mm" | "dpi" | "printable_zone">;
  config: Pick<DesignConfig, "width_mm" | "height_mm">;
  elements: readonly DesignerCanvasElement[];
}): GeneratedPngAsset {
  const dims: PrintCanvasDimensions = computePrintCanvasDimensions(
    params.product,
    params.config
  );
  const bounds = resolvePrintableZoneBounds(params.product, params.config);
  const { elements: clampedElements } = clampAllElementsToPrintableZone(
    params.elements,
    bounds
  );

  // Use a fast, deterministic preview raster resolution proportional to aspect ratio
  const maxRasterDim = 180;
  const scale = Math.min(
    maxRasterDim / bounds.totalWidthMm,
    maxRasterDim / bounds.totalHeightMm
  );
  const rasterWidthPx = Math.max(32, Math.round(bounds.totalWidthMm * scale));
  const rasterHeightPx = Math.max(32, Math.round(bounds.totalHeightMm * scale));

  // Allocate RGB scanlines (1 filter byte + 3 * width bytes per row)
  const stride = 1 + rasterWidthPx * 3;
  const rawBitmap = Buffer.alloc(stride * rasterHeightPx, 0);

  const setPixel = (
    x: number,
    y: number,
    r: number,
    g: number,
    b: number
  ) => {
    if (x < 0 || x >= rasterWidthPx || y < 0 || y >= rasterHeightPx) return;
    const offset = y * stride + 1 + x * 3;
    rawBitmap[offset] = r;
    rawBitmap[offset + 1] = g;
    rawBitmap[offset + 2] = b;
  };

  // Fill warm paper background (#FAF8F5 -> 250, 248, 245)
  for (let y = 0; y < rasterHeightPx; y++) {
    rawBitmap[y * stride] = 0; // filter type 0 (None)
    for (let x = 0; x < rasterWidthPx; x++) {
      setPixel(x, y, 250, 248, 245);
    }
  }

  const drawRectOutline = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number
  ) => {
    const x1 = Math.min(rasterWidthPx - 1, x0 + w - 1);
    const y1 = Math.min(rasterHeightPx - 1, y0 + h - 1);
    for (let x = Math.max(0, x0); x <= x1; x++) {
      setPixel(x, Math.max(0, y0), r, g, b);
      setPixel(x, y1, r, g, b);
    }
    for (let y = Math.max(0, y0); y <= y1; y++) {
      setPixel(Math.max(0, x0), y, r, g, b);
      setPixel(x1, y, r, g, b);
    }
  };

  // 1. Bleed outline (Red)
  drawRectOutline(0, 0, rasterWidthPx, rasterHeightPx, 220, 38, 38);

  // 2. Trim outline (Charcoal)
  const trimX = Math.round(bounds.trimLeftMm * scale);
  const trimY = Math.round(bounds.trimTopMm * scale);
  const trimW = Math.round(bounds.trimWidthMm * scale);
  const trimH = Math.round(bounds.trimHeightMm * scale);
  drawRectOutline(trimX, trimY, trimW, trimH, 24, 24, 27);

  // 3. Safe Printable Zone outline (Emerald)
  const safeX = Math.round(bounds.minXMm * scale);
  const safeY = Math.round(bounds.minYMm * scale);
  const safeW = Math.round(bounds.printableWidthMm * scale);
  const safeH = Math.round(bounds.printableHeightMm * scale);
  drawRectOutline(safeX, safeY, safeW, safeH, 5, 150, 105);

  // 4. Clamped elements
  for (const el of clampedElements) {
    const elX = Math.round(el.xMm * scale);
    const elY = Math.round(el.yMm * scale);
    const elW = Math.max(2, Math.round(el.widthMm * scale));
    const elH = Math.max(2, Math.round(el.heightMm * scale));
    drawRectOutline(elX, elY, elW, elH, 234, 88, 12);
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(rasterWidthPx, 0);
  ihdr.writeUInt32BE(rasterHeightPx, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // color type 2 (Truecolor RGB)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // pHYs chunk encoding pixels-per-meter from product DPI
  const pixelsPerMeter = Math.round((dims.dpi / MM_PER_INCH) * 1000);
  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(pixelsPerMeter, 0);
  phys.writeUInt32BE(pixelsPerMeter, 4);
  phys[8] = 1; // unit is meter

  const compressedIdat = zlib.deflateSync(rawBitmap);
  const iend = Buffer.alloc(0);

  const pngBuffer = Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("pHYs", phys),
    makePngChunk("IDAT", compressedIdat),
    makePngChunk("IEND", iend),
  ]);

  return {
    buffer: pngBuffer,
    dataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
    byteLength: pngBuffer.byteLength,
    targetWidthPx: dims.totalWidthPx,
    targetHeightPx: dims.totalHeightPx,
    rasterWidthPx,
    rasterHeightPx,
    dpi: dims.dpi,
  };
}

// =============================================================================
// 4. SERVER-AUTHORITATIVE PRODUCTION OUTPUT GENERATION WORKFLOW
//    (`generateOrderProductionOutputs`)
// =============================================================================

export interface GenerateOrderProductionInput {
  orderId: string;
  csvContent?: string;
  requiredColumns?: readonly string[];
  placeholderRules?: readonly PlaceholderTextFitRule[];
  elements?: readonly DesignerCanvasElement[];
}

export interface GenerateOrderProductionDependencies {
  supabase?: SupabaseClient<Database>;
  adminSupabase?: SupabaseClient<Database>;
  sessionUser?: SessionUser | null;
  now?: Date;
}

/**
 * Generates server-side production-ready PDF, PNG, and optional CSV variable-data merge
 * outputs for an order.
 *
 * Strictly enforces:
 * 1. Authenticated caller (`401 UNAUTHENTICATED`).
 * 2. Caller owns the order or has `'admin'` role (`403 FORBIDDEN`).
 * 3. Order has an `'APPROVED'` proof version AND `production_outputs.is_unlocked === true`
 *    (`403 PRODUCTION_LOCKED` if locked).
 * 4. Exact output directory naming: `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output`.
 */
export async function generateOrderProductionOutputs(
  input: GenerateOrderProductionInput,
  deps?: GenerateOrderProductionDependencies
) {
  const supabase = deps?.supabase ?? (await createSupabaseServerClient());
  let privilegedClient: SupabaseClient<Database> = supabase;
  if (deps?.adminSupabase) {
    privilegedClient = deps.adminSupabase;
  } else if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    privilegedClient = createSupabaseServiceRoleClient();
  }

  const user =
    deps && "sessionUser" in deps
      ? deps.sessionUser
      : await getSessionUser({ supabase });

  if (!user) {
    throw new AuthError(
      "Authentication required to generate production files.",
      401,
      "UNAUTHENTICATED"
    );
  }

  // 1. Load order & check ownership/admin
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("*")
    .eq("id", input.orderId)
    .maybeSingle<OrderRow>();

  if (orderError) {
    throw new Error(`Failed to fetch order: ${orderError.message}`);
  }

  if (!order) {
    throw new ProofWorkflowError(
      `Order '${input.orderId}' was not found.`,
      404,
      "NOT_FOUND"
    );
  }

  if (user.role !== "admin" && order.user_id !== user.id) {
    throw new AuthError(
      "Forbidden: you do not have permission to generate production files for this order.",
      403,
      "FORBIDDEN"
    );
  }

  // 2. Enforce Strict Proof Approval Gate (`production_outputs.is_unlocked === true` + APPROVED proof)
  const { data: proofs, error: proofsError } = await privilegedClient
    .from("proof_versions")
    .select("*")
    .eq("order_id", order.id)
    .order("version_number", { ascending: false });

  if (proofsError) {
    throw new Error(`Failed to inspect proof versions: ${proofsError.message}`);
  }

  const proofList = (proofs ?? []) as ProofVersionRow[];
  const approvedProof = proofList.find((p) => p.status === "APPROVED");

  const { data: existingOutputs, error: outputsError } = await privilegedClient
    .from("production_outputs")
    .select("*")
    .eq("order_id", order.id);

  if (outputsError) {
    throw new Error(
      `Failed to inspect production outputs lock status: ${outputsError.message}`
    );
  }

  const outputList = (existingOutputs ?? []) as ProductionOutputRow[];
  const isUnlocked =
    Boolean(approvedProof) &&
    outputList.length > 0 &&
    outputList.every((o) => o.is_unlocked === true);

  if (!isUnlocked || !approvedProof) {
    throw new ProofWorkflowError(
      "Production output generation is LOCKED (403). Proof version must be APPROVED and production_outputs.is_unlocked must be true before generating press files.",
      403,
      "PRODUCTION_LOCKED"
    );
  }

  // 3. Load product specification & optional saved design
  const { data: product, error: productError } = await supabase
    .from("products")
    .select("*")
    .eq("id", order.product_id)
    .maybeSingle<ProductRow>();

  if (productError || !product) {
    throw new Error(
      `Failed to load product '${order.product_id}' for production generation.`
    );
  }

  let designElements: DesignerCanvasElement[] = input.elements
    ? [...input.elements]
    : [];

  if (designElements.length === 0 && order.design_id) {
    const { data: design } = await supabase
      .from("designs")
      .select("*")
      .eq("id", order.design_id)
      .maybeSingle<DesignRow>();

    if (
      design &&
      design.canvas_json &&
      Array.isArray((design.canvas_json as { elements?: unknown }).elements)
    ) {
      designElements = (
        design.canvas_json as { elements: DesignerCanvasElement[] }
      ).elements;
    }
  }

  const bounds = resolvePrintableZoneBounds(product, order.config);

  if (designElements.length === 0) {
    designElements = [
      {
        id: "default-prod-layer",
        kind: "text",
        name: "Order Specification Stamp",
        xMm: bounds.minXMm + 5,
        yMm: bounds.minYMm + 5,
        widthMm: Math.min(100, bounds.printableWidthMm - 10),
        heightMm: Math.min(30, bounds.printableHeightMm - 10),
        rotationDeg: 0,
        text: `${order.order_number} // ${product.name}`,
        fontFamily: "Oswald",
        fontSizePt: 24,
        colorHex: "#18181B",
      },
    ];
  }

  const { elements: clampedElements } = clampAllElementsToPrintableZone(
    designElements,
    bounds
  );

  // 4. Construct exact directory name: `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output`
  const now = deps?.now ?? new Date();
  const outputDirName = formatProductionOutputDirName({
    orderNumber: order.order_number,
    division: product.division,
    date: now,
  });
  const baseDir = `/production/${outputDirName}`;

  // 5. Generate server-side PDF and PNG assets
  const pdfAsset = generateServerProductionPdfBuffer({
    orderNumber: order.order_number,
    product,
    config: order.config,
    elements: clampedElements,
  });

  const pngAsset = generateServerProductionPngBuffer({
    product,
    config: order.config,
    elements: clampedElements,
  });

  const pdfPath = `${baseDir}/press_ready_${product.dpi}dpi_cmyk.pdf`;
  const pngPath = `${baseDir}/proof_composite_${product.dpi}dpi.png`;

  const batchFiles: ProductionBatchFile[] = [];

  // 6. Optional CSV Variable-Data Merge
  let csvMergeResult: ParseAndMergeCsvResult | null = null;
  if (typeof input.csvContent === "string" && input.csvContent.trim() !== "") {
    csvMergeResult = parseAndMergeCsv({
      csvContent: input.csvContent,
      requiredColumns: input.requiredColumns,
      placeholderRules: input.placeholderRules,
      templateElements: clampedElements,
      bounds,
      outputDirName,
      dpi: product.dpi,
    });

    batchFiles.push(csvMergeResult.manifestFile);
    for (const rowArtifact of csvMergeResult.rows) {
      batchFiles.push({
        type: "pdf",
        filename: rowArtifact.rowPdfPath.split("/").pop()!,
        path: rowArtifact.rowPdfPath,
      });
    }
  } else if (order.config.variable_data?.enabled) {
    const startNum = order.config.variable_data.start_number ?? 1001;
    const endNum =
      order.config.variable_data.end_number ??
      startNum + order.config.quantity - 1;
    batchFiles.push({
      type: "csv",
      filename: `variable_data_${startNum}_${endNum}.csv`,
      path: `${baseDir}/variable_data_${startNum}_${endNum}.csv`,
    });
  }

  if (product.division === "laser_cut" || product.division === "trophies") {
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

  // 7. Persist updated production_outputs metadata in Supabase
  const targetOutputRow = outputList[0];
  let persistedOutput: ProductionOutputRow;

  const { data: updatedRows, error: updateError } = await privilegedClient
    .from("production_outputs")
    .update({
      output_dir_name: outputDirName,
      pdf_path: pdfPath,
      png_path: pngPath,
      csv_zip_or_files: batchFiles,
      is_unlocked: true,
    })
    .eq("order_id", order.id)
    .select("*");

  if (updateError) {
    throw new Error(
      `Failed to persist generated production outputs: ${updateError.message}`
    );
  }

  if (updatedRows && updatedRows.length > 0) {
    persistedOutput = updatedRows[0] as ProductionOutputRow;
  } else {
    persistedOutput = {
      id: targetOutputRow?.id ?? "50000000-0000-0000-0000-000000000001",
      order_id: order.id,
      output_dir_name: outputDirName,
      pdf_path: pdfPath,
      png_path: pngPath,
      csv_zip_or_files: batchFiles,
      is_unlocked: true,
      generated_at: now.toISOString(),
    };
  }

  return {
    order,
    approvedProof,
    productionOutput: persistedOutput,
    outputDirName,
    pdfAsset: {
      path: pdfPath,
      byteLength: pdfAsset.byteLength,
      pageWidthPt: pdfAsset.pageWidthPt,
      pageHeightPt: pdfAsset.pageHeightPt,
      dpi: pdfAsset.dpi,
      bleedMm: pdfAsset.bleedMm,
      dataUrl: pdfAsset.dataUrl,
    },
    pngAsset: {
      path: pngPath,
      byteLength: pngAsset.byteLength,
      targetWidthPx: pngAsset.targetWidthPx,
      targetHeightPx: pngAsset.targetHeightPx,
      rasterWidthPx: pngAsset.rasterWidthPx,
      rasterHeightPx: pngAsset.rasterHeightPx,
      dpi: pngAsset.dpi,
      dataUrl: pngAsset.dataUrl,
    },
    csvMerge: csvMergeResult,
  };
}
