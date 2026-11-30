import { describe, expect, it } from "vitest";
import {
  computeTextFitForPlaceholder,
  CsvMergeValidationError,
  formatProductionOutputDirName,
  generateOrderProductionOutputs,
  generateServerProductionPdfBuffer,
  generateServerProductionPngBuffer,
  parseAndMergeCsv,
} from "@/lib/print-engine/generator";
import {
  resolvePrintableZoneBounds,
  type DesignerCanvasElement,
} from "@/lib/print-engine";
import { ProofWorkflowError, reviewProofVersion } from "@/lib/proofs/service";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import type {
  Database,
  OrderRow,
  ProductionOutputRow,
  ProofVersionRow,
  SessionUser,
} from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

const CUSTOMER_USER: SessionUser = {
  id: "00000000-0000-0000-0000-000000000002",
  email: "customer@webtoprint.local",
  fullName: "Alex Mercer",
  role: "customer",
  profile: {
    id: "00000000-0000-0000-0000-000000000002",
    email: "customer@webtoprint.local",
    full_name: "Alex Mercer",
    role: "customer",
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
};

function createProductionGeneratorMockSupabase(options?: {
  initialProofStatus?: "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
  initialUnlocked?: boolean;
  orderNumber?: string;
}) {
  const raceBibProduct = SEEDED_PRODUCTS_FALLBACK[1]; // race_event_numbers
  const orderId = "30000000-0000-0000-0000-000000000042";
  const orderNumber = options?.orderNumber ?? "ORD-1042";

  const state: {
    order: OrderRow;
    proofs: ProofVersionRow[];
    outputs: ProductionOutputRow[];
  } = {
    order: {
      id: orderId,
      order_number: orderNumber,
      user_id: CUSTOMER_USER.id,
      product_id: raceBibProduct.id,
      design_id: null,
      status: options?.initialProofStatus === "APPROVED" ? "PRODUCTION" : "PROOF",
      config: {
        width_mm: 210,
        height_mm: 150,
        material_id: "tyvek_75gsm_pro",
        orientation: "landscape",
        quantity: 3,
      },
      pricing_breakdown: {} as OrderRow["pricing_breakdown"],
      xero_payload: {},
      payment_status: "PAID_TEST",
      created_at: "2026-11-28T09:00:00Z",
      updated_at: "2026-11-28T09:00:00Z",
    },
    proofs: [
      {
        id: "40000000-0000-0000-0000-000000000042",
        order_id: orderId,
        version_number: 1,
        preview_url: `/production/${orderNumber}_race_event_numbers_2026-11-28_Output/proof_preview_300dpi.png`,
        status: options?.initialProofStatus ?? "PENDING",
        change_notes: "Initial proof v1.",
        approved_by:
          options?.initialProofStatus === "APPROVED" ? CUSTOMER_USER.id : null,
        approved_at:
          options?.initialProofStatus === "APPROVED"
            ? "2026-11-28T09:30:00Z"
            : null,
        created_at: "2026-11-28T09:00:00Z",
      },
    ],
    outputs: [
      {
        id: "50000000-0000-0000-0000-000000000042",
        order_id: orderId,
        output_dir_name: `${orderNumber}_race_event_numbers_2026-11-28_Output`,
        pdf_path: `/production/${orderNumber}_race_event_numbers_2026-11-28_Output/press_ready_300dpi.pdf`,
        png_path: `/production/${orderNumber}_race_event_numbers_2026-11-28_Output/proof_preview_300dpi.png`,
        csv_zip_or_files: [],
        is_unlocked: options?.initialUnlocked ?? false,
        generated_at: "2026-11-28T09:00:00Z",
      },
    ],
  };

  const client = {
    from: (table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data: state.order.id === val ? state.order : null,
                error: null,
              }),
            }),
          }),
          update: (patch: Partial<OrderRow>) => ({
            eq: (_col: string, val: string) => {
              if (state.order.id === val) {
                state.order = { ...state.order, ...patch };
              }
              return {
                select: () => ({
                  single: async () => ({ data: state.order, error: null }),
                }),
              };
            },
          }),
        };
      }

      if (table === "products") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data:
                  SEEDED_PRODUCTS_FALLBACK.find((p) => p.id === val) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "proof_versions") {
        return {
          select: () => ({
            eq: (col: string, val: string) => {
              const filtered = state.proofs.filter(
                (p) => (p as Record<string, unknown>)[col] === val
              );
              return {
                maybeSingle: async () => ({
                  data: filtered[0] ?? null,
                  error: null,
                }),
                order: async (
                  _orderCol: string,
                  opts?: { ascending?: boolean }
                ) => ({
                  data: [...filtered].sort((a, b) =>
                    opts?.ascending === false
                      ? b.version_number - a.version_number
                      : a.version_number - b.version_number
                  ),
                  error: null,
                }),
              };
            },
          }),
          update: (patch: Partial<ProofVersionRow>) => ({
            eq: (col1: string, val1: string) => ({
              select: () => ({
                single: async () => {
                  let updated: ProofVersionRow | null = null;
                  state.proofs = state.proofs.map((p) => {
                    if ((p as Record<string, unknown>)[col1] === val1) {
                      updated = { ...p, ...patch };
                      return updated;
                    }
                    return p;
                  });
                  return { data: updated, error: null };
                },
              }),
            }),
          }),
        };
      }

      if (table === "production_outputs") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => {
              const matched = state.outputs.filter((o) => o.order_id === val);
              return Promise.resolve({ data: matched, error: null });
            },
          }),
          update: (patch: Partial<ProductionOutputRow>) => ({
            eq: (_col: string, val: string) => {
              state.outputs = state.outputs.map((o) =>
                o.order_id === val ? { ...o, ...patch } : o
              );
              return Object.assign(
                Promise.resolve({ data: state.outputs, error: null }),
                {
                  select: async () => ({ data: state.outputs, error: null }),
                }
              );
            },
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  } as unknown as SupabaseClient<Database>;

  return { client, state };
}

describe("Milestone 4: Server-Side Production File Generator & CSV Variable-Data Merge", () => {
  describe("1. Output Directory Naming Convention", () => {
    it("formats directory name strictly as ${order.order_number}_${product.division}_${YYYY-MM-DD}_Output", () => {
      const dirName = formatProductionOutputDirName({
        orderNumber: "ORD-1042",
        division: "race_event_numbers",
        date: new Date("2026-11-28T14:30:00Z"),
      });

      expect(dirName).toBe("ORD-1042_race_event_numbers_2026-11-28_Output");

      const mtbDirName = formatProductionOutputDirName({
        orderNumber: "WTP-2026-0099",
        division: "mtb_boards",
        date: "2026-11-28",
      });

      expect(mtbDirName).toBe("WTP-2026-0099_mtb_boards_2026-11-28_Output");
    });
  });

  describe("2. Proof-Gate Lock Enforcement on Server Generation", () => {
    it("rejects production file generation with 403 PRODUCTION_LOCKED when proof is PENDING or is_unlocked is false", async () => {
      const { client, state } = createProductionGeneratorMockSupabase({
        initialProofStatus: "PENDING",
        initialUnlocked: false,
      });

      await expect(
        generateOrderProductionOutputs(
          {
            orderId: state.order.id,
          },
          {
            supabase: client,
            adminSupabase: client,
            sessionUser: CUSTOMER_USER,
            now: new Date("2026-11-28T16:00:00Z"),
          }
        )
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "PRODUCTION_LOCKED",
      } satisfies Partial<ProofWorkflowError>);
    });

    it("generates valid server-side PDF, PNG, and CSV merge outputs under ${order.order_number}_${product.division}_${YYYY-MM-DD}_Output once unlocked", async () => {
      const { client, state } = createProductionGeneratorMockSupabase({
        initialProofStatus: "PENDING",
        initialUnlocked: false,
        orderNumber: "ORD-1042",
      });

      // Step 1: Approve proof v1 to unlock production_outputs
      await reviewProofVersion(
        {
          proofId: state.proofs[0].id,
          action: "APPROVE",
        },
        {
          supabase: client,
          adminSupabase: client,
          sessionUser: CUSTOMER_USER,
          now: new Date("2026-11-28T16:05:00Z"),
        }
      );

      expect(state.outputs[0].is_unlocked).toBe(true);

      // Step 2: Generate production outputs with variable CSV batch data
      const csvInput = [
        "RUNNER_NUMBER,RIDER_NAME,TEAM",
        "1001,SIPHO NKOSI,ATLANTIC TRAIL CLUB",
        "1002,ALEXANDRA VAN DER MERWE-SCHMIDT,TABLE MOUNTAIN ULTRA ENDURANCE SQUADRON",
        "1003,LIAM CHEN,CAPE PENINSULA RUNNERS",
      ].join("\n");

      const templateElements: DesignerCanvasElement[] = [
        {
          id: "bib-num",
          kind: "text",
          name: "Runner Number",
          xMm: 20,
          yMm: 25,
          widthMm: 160,
          heightMm: 45,
          rotationDeg: 0,
          text: "{{RUNNER_NUMBER}}",
          fontFamily: "Oswald",
          fontSizePt: 64,
          colorHex: "#18181B",
        },
        {
          id: "rider-name",
          kind: "text",
          name: "Rider Name",
          xMm: 20,
          yMm: 80,
          widthMm: 90,
          heightMm: 22,
          rotationDeg: 0,
          text: "{{RIDER_NAME}}",
          fontFamily: "Inter",
          fontSizePt: 32,
          colorHex: "#EA580C",
        },
      ];

      const result = await generateOrderProductionOutputs(
        {
          orderId: state.order.id,
          csvContent: csvInput,
          requiredColumns: ["RUNNER_NUMBER", "RIDER_NAME", "TEAM"],
          elements: templateElements,
          placeholderRules: [
            {
              column: "RUNNER_NUMBER",
              maxWidthMm: 150,
              minFontSize: 24,
              maxFontSize: 64,
              preferredFontSizePt: 64,
            },
            {
              column: "RIDER_NAME",
              maxWidthMm: 60, // Narrow 60mm box to trigger shrink-to-fit on long names
              minFontSize: 12,
              maxFontSize: 32,
              preferredFontSizePt: 32,
            },
          ],
        },
        {
          supabase: client,
          adminSupabase: client,
          sessionUser: CUSTOMER_USER,
          now: new Date("2026-11-28T16:10:00Z"),
        }
      );

      // Verify exact directory name
      expect(result.outputDirName).toBe(
        "ORD-1042_race_event_numbers_2026-11-28_Output"
      );
      expect(result.productionOutput.output_dir_name).toBe(
        "ORD-1042_race_event_numbers_2026-11-28_Output"
      );
      expect(result.productionOutput.is_unlocked).toBe(true);

      // Verify PDF & PNG binary signatures and paths
      expect(result.pdfAsset.path).toBe(
        "/production/ORD-1042_race_event_numbers_2026-11-28_Output/press_ready_300dpi_cmyk.pdf"
      );
      expect(result.pdfAsset.byteLength).toBeGreaterThan(200);
      expect(result.pdfAsset.dataUrl.startsWith("data:application/pdf;base64,")).toBe(
        true
      );

      expect(result.pngAsset.path).toBe(
        "/production/ORD-1042_race_event_numbers_2026-11-28_Output/proof_composite_300dpi.png"
      );
      expect(result.pngAsset.byteLength).toBeGreaterThan(100);
      expect(result.pngAsset.dataUrl.startsWith("data:image/png;base64,")).toBe(
        true
      );

      // Verify CSV merge output artifacts under the order's outputDirName
      expect(result.csvMerge).not.toBeNull();
      expect(result.csvMerge?.rowCount).toBe(3);
      expect(result.csvMerge?.rows[0].rowPdfPath).toBe(
        "/production/ORD-1042_race_event_numbers_2026-11-28_Output/rows/row_0001_300dpi.pdf"
      );

      // Row 2 has a very long rider name ("ALEXANDRA VAN DER MERWE-SCHMIDT") inside a 60mm box:
      // verify shrink-to-fit reduced the font size compared to Row 1 ("SIPHO NKOSI")
      const row1NameFit =
        result.csvMerge!.rows[0].fittedPlaceholders["RIDER_NAME"];
      const row2NameFit =
        result.csvMerge!.rows[1].fittedPlaceholders["RIDER_NAME"];

      expect(row2NameFit.wasShrunkToFit).toBe(true);
      expect(row2NameFit.computedFontSizePt).toBeLessThan(
        row1NameFit.computedFontSizePt
      );
      expect(row2NameFit.computedFontSizePt).toBeGreaterThanOrEqual(12);
      expect(row2NameFit.computedFontSizePt).toBeLessThanOrEqual(32);
    });
  });

  describe("3. CSV Validation & Malformed CSV Rejection", () => {
    it("rejects empty CSV, header-only CSV, unclosed quotes, mismatched column counts, and missing required columns", () => {
      // Empty CSV
      expect(() => parseAndMergeCsv({ csvContent: "   " })).toThrowError(
        CsvMergeValidationError
      );

      // Header-only CSV (no data rows)
      try {
        parseAndMergeCsv({ csvContent: "RUNNER_NUMBER,RIDER_NAME\n" });
        expect.unreachable("Should have thrown NO_DATA_ROWS");
      } catch (err) {
        expect(err).toBeInstanceOf(CsvMergeValidationError);
        expect((err as CsvMergeValidationError).code).toBe("NO_DATA_ROWS");
      }

      // Missing required column
      try {
        parseAndMergeCsv({
          csvContent: "RUNNER_NUMBER,RIDER_NAME\n1001,Alex Mercer",
          requiredColumns: ["RUNNER_NUMBER", "TRANSPONDER_CHIP_ID"],
        });
        expect.unreachable("Should have thrown MISSING_REQUIRED_COLUMNS");
      } catch (err) {
        expect(err).toBeInstanceOf(CsvMergeValidationError);
        expect((err as CsvMergeValidationError).code).toBe(
          "MISSING_REQUIRED_COLUMNS"
        );
        expect((err as CsvMergeValidationError).column).toBe(
          "TRANSPONDER_CHIP_ID"
        );
      }

      // Malformed CSV: unclosed quote
      try {
        parseAndMergeCsv({
          csvContent: 'RUNNER_NUMBER,RIDER_NAME\n1001,"Unclosed Quote Rider',
        });
        expect.unreachable("Should have thrown MALFORMED_CSV");
      } catch (err) {
        expect(err).toBeInstanceOf(CsvMergeValidationError);
        expect((err as CsvMergeValidationError).code).toBe("MALFORMED_CSV");
      }

      // Malformed CSV: row column count mismatch
      try {
        parseAndMergeCsv({
          csvContent:
            "RUNNER_NUMBER,RIDER_NAME,TEAM\n1001,Alex Mercer,Cape Trail\n1002,OnlyTwoCols",
        });
        expect.unreachable("Should have thrown MALFORMED_CSV on row 3");
      } catch (err) {
        expect(err).toBeInstanceOf(CsvMergeValidationError);
        expect((err as CsvMergeValidationError).code).toBe("MALFORMED_CSV");
        expect((err as CsvMergeValidationError).rowNumber).toBe(3);
      }
    });
  });

  describe("4. Server-Side Text-Fitting Rules (Shrink-to-Fit, Tracking & Min/Max Font Bounds)", () => {
    it("enforces minFontSize, maxFontSize, horizontal tracking condensation, and shrink-to-fit scaling", () => {
      // 1. Short string with preferredFontSizePt (120pt) above maxFontSize (60pt) -> clamped to maxFontSize (60pt)
      const clampedMax = computeTextFitForPlaceholder("101", {
        column: "BIB",
        maxWidthMm: 150,
        preferredFontSizePt: 120,
        minFontSize: 14,
        maxFontSize: 60,
      });
      expect(clampedMax.wasClampedToMaxFont).toBe(true);
      expect(clampedMax.computedFontSizePt).toBe(60);

      // 2. Medium-long string that overflows a 50mm box -> shrinks to fit and condenses horizontal tracking (< 0)
      const shrunkFit = computeTextFitForPlaceholder(
        "NORTHERN SUBURBS MOUNTAIN BIKE RACING SYNDICATE",
        {
          column: "TEAM",
          maxWidthMm: 50,
          preferredFontSizePt: 28,
          minFontSize: 8,
          maxFontSize: 28,
          baseTrackingEm: 0,
          minTrackingEm: -0.06,
        }
      );
      expect(shrunkFit.wasShrunkToFit).toBe(true);
      expect(shrunkFit.trackingEm).toBeLessThan(0);
      expect(shrunkFit.trackingEm).toBeGreaterThanOrEqual(-0.06);
      expect(shrunkFit.computedFontSizePt).toBeLessThan(28);
      expect(shrunkFit.computedFontSizePt).toBeGreaterThanOrEqual(8);

      // 3. Extremely long string in a tiny 20mm box -> never drops below strict minFontSize (12pt)
      const clampedMin = computeTextFitForPlaceholder(
        "ULTRA-LONG-CORPORATE-TEAM-SPONSORSHIP-NAME-THAT-HITS-MIN-FONT-FLOOR-1234567890",
        {
          column: "SPONSOR",
          maxWidthMm: 20,
          preferredFontSizePt: 36,
          minFontSize: 12,
          maxFontSize: 36,
        }
      );
      expect(clampedMin.wasShrunkToFit).toBe(true);
      expect(clampedMin.wasClampedToMinFont).toBe(true);
      expect(clampedMin.computedFontSizePt).toBe(12);
    });

    it("builds valid binary PDF (%PDF-1.4) and PNG (\x89PNG) buffers directly on the server", () => {
      const product = SEEDED_PRODUCTS_FALLBACK[0];
      const config = {
        width_mm: 100,
        height_mm: 100,
        material_id: "gloss_vinyl",
        orientation: "square" as const,
        quantity: 50,
      };
      const bounds = resolvePrintableZoneBounds(product, config);

      const elements: DesignerCanvasElement[] = [
        {
          id: "test-text",
          kind: "text",
          name: "Sticker Title",
          xMm: bounds.minXMm + 10,
          yMm: bounds.minYMm + 10,
          widthMm: 60,
          heightMm: 25,
          rotationDeg: 0,
          text: "APEX ENDURO",
          fontSizePt: 24,
        },
      ];

      const pdf = generateServerProductionPdfBuffer({
        orderNumber: "ORD-1042",
        product,
        config,
        elements,
      });
      expect(pdf.buffer.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
      expect(pdf.buffer.toString("ascii")).toContain("%%EOF");

      const png = generateServerProductionPngBuffer({
        product,
        config,
        elements,
      });
      // Standard 8-byte PNG magic header: 137 80 78 71 13 10 26 10
      expect(png.buffer[0]).toBe(137);
      expect(png.buffer.subarray(1, 4).toString("ascii")).toBe("PNG");
    });
  });
});
