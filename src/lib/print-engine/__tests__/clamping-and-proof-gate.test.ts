import { describe, expect, it } from "vitest";
import {
  clampAllElementsToPrintableZone,
  clampElementToPrintableZone,
  generateProofSvgDataUrl,
  MAX_ARTWORK_FILE_SIZE_BYTES,
  resolvePrintableZoneBounds,
  validateArtworkUploadFile,
  type DesignerCanvasElement,
} from "@/lib/print-engine";
import {
  createOrderProofVersion,
  getUnlockedProductionOutputs,
  listOrderProofsAndOutputGate,
  ProofWorkflowError,
  reviewProofVersion,
} from "@/lib/proofs/service";
import { processSaveDesign } from "@/lib/orders/service";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import type {
  Database,
  DesignRow,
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

/**
 * In-memory stateful mock Supabase client for testing full proof-versioning
 * and strict production approval gate transitions (`PENDING` -> `APPROVED` -> `CHANGES_REQUESTED`).
 */
function createStatefulProofMockSupabase() {
  const product = SEEDED_PRODUCTS_FALLBACK[1]; // race_event_numbers (bleed 3mm, safe_margin 8mm)

  const state: {
    order: OrderRow;
    proofs: ProofVersionRow[];
    outputs: ProductionOutputRow[];
    designs: DesignRow[];
  } = {
    order: {
      id: "30000000-0000-0000-0000-000000000001",
      order_number: "WTP-2026-0001",
      user_id: CUSTOMER_USER.id,
      product_id: product.id,
      design_id: null,
      status: "PROOF",
      config: {
        width_mm: 210,
        height_mm: 150,
        material_id: "tyvek_75gsm_pro",
        orientation: "landscape",
        quantity: 250,
      },
      pricing_breakdown: {} as OrderRow["pricing_breakdown"],
      xero_payload: {},
      payment_status: "PAID_TEST",
      created_at: "2026-11-28T08:00:00Z",
      updated_at: "2026-11-28T08:00:00Z",
    },
    proofs: [
      {
        id: "40000000-0000-0000-0000-000000000001",
        order_id: "30000000-0000-0000-0000-000000000001",
        version_number: 1,
        preview_url:
          "https://storage.webtoprint.local/proofs/WTP-2026-0001-v1.png",
        status: "PENDING",
        change_notes: "Initial proof v1.",
        approved_by: null,
        approved_at: null,
        created_at: "2026-11-28T08:00:00Z",
      },
    ],
    outputs: [
      {
        id: "50000000-0000-0000-0000-000000000001",
        order_id: "30000000-0000-0000-0000-000000000001",
        output_dir_name: "WTP-2026-0001_race_event_numbers_20261128_Output",
        pdf_path:
          "/production/WTP-2026-0001_race_event_numbers_20261128_Output/press_ready_300dpi.pdf",
        png_path:
          "/production/WTP-2026-0001_race_event_numbers_20261128_Output/proof_preview_300dpi.png",
        csv_zip_or_files: [
          {
            type: "zip",
            filename: "production_bundle.zip",
            path: "/production/WTP-2026-0001_race_event_numbers_20261128_Output/production_bundle.zip",
          },
        ],
        is_unlocked: false,
        generated_at: "2026-11-28T08:00:00Z",
      },
    ],
    designs: [],
  };

  const client = {
    from: (table: string) => {
      if (table === "products") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data:
                  SEEDED_PRODUCTS_FALLBACK.find(
                    (p) => p.id === val || p.slug === val
                  ) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }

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
                  single: async () => ({
                    data: state.order,
                    error: null,
                  }),
                }),
              };
            },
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
                order: (
                  _orderCol: string,
                  opts?: { ascending?: boolean }
                ) => {
                  const sorted = [...filtered].sort((a, b) =>
                    opts?.ascending === false
                      ? b.version_number - a.version_number
                      : a.version_number - b.version_number
                  );
                  return Promise.resolve({ data: sorted, error: null });
                },
              };
            },
          }),
          insert: (row: Partial<ProofVersionRow>) => {
            const created: ProofVersionRow = {
              id: `40000000-0000-0000-0000-00000000000${state.proofs.length + 1}`,
              order_id: row.order_id!,
              version_number: row.version_number!,
              preview_url: row.preview_url!,
              status: row.status ?? "PENDING",
              change_notes: row.change_notes ?? null,
              approved_by: row.approved_by ?? null,
              approved_at: row.approved_at ?? null,
              created_at: new Date().toISOString(),
            };
            state.proofs.push(created);
            return {
              select: () => ({
                single: async () => ({
                  data: created,
                  error: null,
                }),
              }),
            };
          },
          update: (patch: Partial<ProofVersionRow>) => ({
            eq: (col1: string, val1: string) => {
              const applyUpdate = (col2?: string, val2?: string) => {
                let lastUpdated: ProofVersionRow | null = null;
                state.proofs = state.proofs.map((p) => {
                  const match1 = (p as Record<string, unknown>)[col1] === val1;
                  const match2 =
                    !col2 || (p as Record<string, unknown>)[col2] === val2;
                  if (match1 && match2) {
                    lastUpdated = { ...p, ...patch };
                    return lastUpdated;
                  }
                  return p;
                });
                return lastUpdated;
              };

              return {
                eq: async (col2: string, val2: string) => {
                  applyUpdate(col2, val2);
                  return { data: state.proofs, error: null };
                },
                select: () => ({
                  single: async () => {
                    const updated = applyUpdate();
                    return { data: updated, error: null };
                  },
                }),
              };
            },
          }),
        };
      }

      if (table === "production_outputs") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => {
              const matched = state.outputs.filter((o) => o.order_id === val);
              return Object.assign(
                Promise.resolve({ data: matched, error: null }),
                {
                  order: async () => ({ data: matched, error: null }),
                }
              );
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

      if (table === "designs") {
        return {
          insert: (row: Partial<DesignRow>) => {
            const created: DesignRow = {
              id: `20000000-0000-0000-0000-00000000000${state.designs.length + 1}`,
              user_id: row.user_id!,
              product_id: row.product_id!,
              title: row.title!,
              config: row.config!,
              canvas_json: row.canvas_json ?? {},
              uploaded_artwork_url: row.uploaded_artwork_url ?? null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            state.designs.push(created);
            return {
              select: () => ({
                single: async () => ({
                  data: created,
                  error: null,
                }),
              }),
            };
          },
        };
      }

      throw new Error(`Unexpected table in test mock: ${table}`);
    },
  } as unknown as SupabaseClient<Database>;

  return { client, state };
}

describe("Milestone 3: Strict Printable-Zone Clamping & Artwork Validation", () => {
  const raceBibProduct = SEEDED_PRODUCTS_FALLBACK[1]; // bleed 3mm, safe_margin 8mm => inset 11mm
  const bounds = resolvePrintableZoneBounds(raceBibProduct, {
    width_mm: 210,
    height_mm: 150,
  });

  it("derives exact bleed, trim, and printable-zone coordinates in millimeters", () => {
    // Full bleed: 210 + 6 = 216mm width, 150 + 6 = 156mm height
    expect(bounds.totalWidthMm).toBe(216);
    expect(bounds.totalHeightMm).toBe(156);
    // Inset = bleed (3mm) + safe_margin (8mm) = 11mm
    expect(bounds.minXMm).toBe(11);
    expect(bounds.minYMm).toBe(11);
    // Safe width = 210 - 16 = 194mm, Safe height = 150 - 16 = 134mm
    expect(bounds.printableWidthMm).toBe(194);
    expect(bounds.printableHeightMm).toBe(134);
    expect(bounds.maxXMm).toBe(205);
    expect(bounds.maxYMm).toBe(145);
  });

  it("clamps elements dragged past top-left (into bleed/margin) back to [minXMm, minYMm]", () => {
    const draggedOutTopLeft = clampElementToPrintableZone(
      {
        id: "el-1",
        kind: "text",
        name: "Runner Number",
        xMm: -25,
        yMm: 2,
        widthMm: 60,
        heightMm: 30,
        rotationDeg: 0,
      },
      bounds
    );

    expect(draggedOutTopLeft.wasClamped).toBe(true);
    expect(draggedOutTopLeft.clampedAxes).toEqual(["x", "y"]);
    expect(draggedOutTopLeft.element.xMm).toBe(bounds.minXMm); // 11mm
    expect(draggedOutTopLeft.element.yMm).toBe(bounds.minYMm); // 11mm
  });

  it("clamps elements dragged past bottom-right so their right/bottom edges never cross [maxXMm, maxYMm]", () => {
    const draggedOutBottomRight = clampElementToPrintableZone(
      {
        id: "el-2",
        kind: "artwork",
        name: "Sponsor Logo",
        xMm: 185,
        yMm: 135,
        widthMm: 50,
        heightMm: 25,
        rotationDeg: 0,
      },
      bounds
    );

    expect(draggedOutBottomRight.wasClamped).toBe(true);
    expect(draggedOutBottomRight.element.xMm).toBe(bounds.maxXMm - 50); // 205 - 50 = 155mm
    expect(draggedOutBottomRight.element.yMm).toBe(bounds.maxYMm - 25); // 145 - 25 = 120mm
    expect(
      draggedOutBottomRight.element.xMm + draggedOutBottomRight.element.widthMm
    ).toBeLessThanOrEqual(bounds.maxXMm);
    expect(
      draggedOutBottomRight.element.yMm + draggedOutBottomRight.element.heightMm
    ).toBeLessThanOrEqual(bounds.maxYMm);
  });

  it("clamps oversized elements and rotated elements so their rotated bounding box stays inside printable bounds", () => {
    const oversized = clampElementToPrintableZone(
      {
        id: "el-3",
        kind: "artwork",
        name: "Oversized Full Background",
        xMm: 0,
        yMm: 0,
        widthMm: 500,
        heightMm: 400,
        rotationDeg: 0,
      },
      bounds
    );

    expect(oversized.wasClamped).toBe(true);
    expect(oversized.element.widthMm).toBe(bounds.printableWidthMm); // 194mm
    expect(oversized.element.heightMm).toBe(bounds.printableHeightMm); // 134mm
    expect(oversized.element.xMm).toBe(bounds.minXMm);
    expect(oversized.element.yMm).toBe(bounds.minYMm);

    // 90-degree rotated wide banner (180mm wide x 40mm tall -> rotated AABB is 40mm wide x 180mm tall > 134mm printableHeight)
    const rotatedBanner = clampElementToPrintableZone(
      {
        id: "el-4",
        kind: "text",
        name: "Vertical Rotated Banner",
        xMm: 11,
        yMm: 11,
        widthMm: 180,
        heightMm: 40,
        rotationDeg: 90,
      },
      bounds
    );

    expect(rotatedBanner.wasClamped).toBe(true);
    // Scaled down so rotated height <= 134mm
    expect(rotatedBanner.element.widthMm).toBeLessThanOrEqual(
      bounds.printableHeightMm
    );
  });

  it("validates artwork file types (PDF, SVG, AI, PNG) and file size limits", () => {
    for (const validName of [
      "vector-die.pdf",
      "brand-mark.svg",
      "master-plate.ai",
      "high-res-300dpi.png",
    ]) {
      const res = validateArtworkUploadFile({
        fileName: validName,
        sizeBytes: 512 * 1024,
      });
      expect(res.ok).toBe(true);
    }

    const badFormat = validateArtworkUploadFile({
      fileName: "malware.exe",
      sizeBytes: 1024,
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.code).toBe("UNSUPPORTED_FORMAT");
    }

    const tooLarge = validateArtworkUploadFile({
      fileName: "huge-press-sheet.pdf",
      sizeBytes: MAX_ARTWORK_FILE_SIZE_BYTES + 1,
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.code).toBe("FILE_TOO_LARGE");
    }
  });

  it("clamps all elements and generates a proof SVG snapshot when saving a design", async () => {
    const { client } = createStatefulProofMockSupabase();

    const outOfBoundsElements: DesignerCanvasElement[] = [
      {
        id: "layer-1",
        kind: "text",
        name: "Out of Bounds Header",
        xMm: -50,
        yMm: -20,
        widthMm: 400,
        heightMm: 300,
        rotationDeg: 0,
        text: "CLAMP ME",
      },
    ];

    const saveResult = await processSaveDesign(
      {
        productId: raceBibProduct.id,
        title: "Clamped Trail Bib Design",
        config: {
          width_mm: 210,
          height_mm: 150,
          material_id: "tyvek_75gsm_pro",
          orientation: "landscape",
          quantity: 250,
        },
        elements: outOfBoundsElements,
      },
      {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
      }
    );

    expect(saveResult.anyClamped).toBe(true);
    expect(saveResult.clampedElements[0].xMm).toBe(11);
    expect(saveResult.clampedElements[0].yMm).toBe(11);
    expect(saveResult.clampedElements[0].widthMm).toBe(194);
    expect(saveResult.clampedElements[0].heightMm).toBe(134);
    expect(saveResult.previewDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});

describe("Milestone 3: Proof Versioning & Strict Production Approval Gate", () => {
  it("denies production output file access (403 PRODUCTION_LOCKED) while proof v1 is PENDING", async () => {
    const { client, state } = createStatefulProofMockSupabase();

    const initialGate = await listOrderProofsAndOutputGate(state.order.id, {
      supabase: client,
      adminSupabase: client,
      sessionUser: CUSTOMER_USER,
    });

    expect(initialGate.hasApprovedProof).toBe(false);
    expect(initialGate.isUnlocked).toBe(false);
    expect(initialGate.productionOutputs[0].pdf_path).toBe(
      "[LOCKED_UNTIL_PROOF_APPROVED]"
    );

    await expect(
      getUnlockedProductionOutputs(state.order.id, {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "PRODUCTION_LOCKED",
    } satisfies Partial<ProofWorkflowError>);
  });

  it("unlocks production_outputs when proof v1 is APPROVED, and re-locks + stages v2 when CHANGES_REQUESTED", async () => {
    const { client, state } = createStatefulProofMockSupabase();
    const proofV1Id = state.proofs[0].id;

    // 1. Customer approves proof v1 -> unlocks production_outputs
    const approveRes = await reviewProofVersion(
      {
        proofId: proofV1Id,
        action: "APPROVE",
      },
      {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
        now: new Date("2026-11-28T15:00:00Z"),
      }
    );

    expect(approveRes.proofVersion.status).toBe("APPROVED");
    expect(approveRes.proofVersion.approved_by).toBe(CUSTOMER_USER.id);
    expect(approveRes.proofVersion.approved_at).toBe(
      "2026-11-28T15:00:00.000Z"
    );
    expect(approveRes.isUnlocked).toBe(true);
    expect(state.outputs[0].is_unlocked).toBe(true);

    // Production files are now accessible through the gate
    const unlockedAccess = await getUnlockedProductionOutputs(state.order.id, {
      supabase: client,
      adminSupabase: client,
      sessionUser: CUSTOMER_USER,
    });
    expect(unlockedAccess.isUnlocked).toBe(true);
    expect(unlockedAccess.productionOutputs[0].pdf_path).toContain(
      "press_ready_300dpi.pdf"
    );

    // 2. Customer requests changes on v1 -> marks v1 CHANGES_REQUESTED, stages v2 PENDING, and re-locks production_outputs
    const revisionRes = await reviewProofVersion(
      {
        proofId: proofV1Id,
        action: "REQUEST_CHANGES",
        changeNotes: "Enlarge sponsor logo by 15% and shift runner number down.",
      },
      {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
      }
    );

    expect(revisionRes.proofVersion.status).toBe("CHANGES_REQUESTED");
    expect(revisionRes.proofVersion.change_notes).toContain(
      "Enlarge sponsor logo by 15%"
    );
    expect(revisionRes.nextProofVersion).not.toBeNull();
    expect(revisionRes.nextProofVersion?.version_number).toBe(2);
    expect(revisionRes.nextProofVersion?.status).toBe("PENDING");
    expect(revisionRes.isUnlocked).toBe(false);
    expect(state.outputs[0].is_unlocked).toBe(false);

    // Gate now blocks access again with 403 PRODUCTION_LOCKED until v2 is approved
    await expect(
      getUnlockedProductionOutputs(state.order.id, {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "PRODUCTION_LOCKED",
    });

    // 3. Approving v2 unlocks production_outputs again
    const approveV2Res = await reviewProofVersion(
      {
        proofId: revisionRes.nextProofVersion!.id,
        action: "APPROVE",
      },
      {
        supabase: client,
        adminSupabase: client,
        sessionUser: CUSTOMER_USER,
      }
    );

    expect(approveV2Res.proofVersion.version_number).toBe(2);
    expect(approveV2Res.proofVersion.status).toBe("APPROVED");
    expect(approveV2Res.isUnlocked).toBe(true);
    expect(state.outputs[0].is_unlocked).toBe(true);
  });
});
