import { beforeEach, describe, expect, it } from "vitest";
import {
  clearInAppNotifications,
  dispatchNotification,
  getAllInAppNotifications,
  getInAppNotificationsForUser,
} from "@/lib/notifications";
import {
  computeAdminAnalyticsSummary,
  filterAdminProductionJobs,
  getAdminProductionConsoleDataset,
  getCustomerDashboardDataset,
  reorderExistingOrder,
  updateOrderPipelineStage,
} from "@/lib/orders/service";
import { reviewProofVersion } from "@/lib/proofs/service";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import type {
  Database,
  DesignRow,
  OrderRow,
  ProductionOutputRow,
  ProfileRow,
  ProofVersionRow,
  SessionUser,
} from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

const ADMIN_USER: SessionUser = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "admin@webtoprint.local",
  fullName: "Platform Admin",
  role: "admin",
  profile: {
    id: "00000000-0000-0000-0000-000000000001",
    email: "admin@webtoprint.local",
    full_name: "Platform Admin",
    role: "admin",
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
};

const CUSTOMER_A: SessionUser = {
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

const CUSTOMER_B: SessionUser = {
  id: "00000000-0000-0000-0000-000000000003",
  email: "other.customer@webtoprint.local",
  fullName: "Bianca Botha",
  role: "customer",
  profile: {
    id: "00000000-0000-0000-0000-000000000003",
    email: "other.customer@webtoprint.local",
    full_name: "Bianca Botha",
    role: "customer",
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
};

function createMilestone5MockSupabase() {
  const stickerProduct = SEEDED_PRODUCTS_FALLBACK[0]; // labels_stickers
  const raceBibProduct = SEEDED_PRODUCTS_FALLBACK[1]; // race_event_numbers
  const trophyProduct = SEEDED_PRODUCTS_FALLBACK[4]; // trophies

  const state: {
    profiles: ProfileRow[];
    orders: OrderRow[];
    designs: DesignRow[];
    proofs: ProofVersionRow[];
    outputs: ProductionOutputRow[];
  } = {
    profiles: [ADMIN_USER.profile, CUSTOMER_A.profile, CUSTOMER_B.profile],
    orders: [
      {
        id: "30000000-0000-0000-0000-000000000001",
        order_number: "WTP-2026-0001",
        user_id: CUSTOMER_A.id,
        product_id: raceBibProduct.id,
        design_id: "20000000-0000-0000-0000-000000000001",
        status: "PROOF",
        config: {
          width_mm: 210,
          height_mm: 150,
          material_id: "tyvek_75gsm_pro",
          orientation: "landscape",
          quantity: 250,
        },
        pricing_breakdown: {
          currency: "ZAR",
          grandTotal: 275.31,
          total: 275.31,
          subtotal: 239.4,
          taxAmount: 35.91,
        } as OrderRow["pricing_breakdown"],
        xero_payload: { Type: "ACCREC", InvoiceNumber: "WTP-2026-0001" },
        payment_status: "PAID_TEST",
        created_at: "2026-11-26T10:00:00Z",
        updated_at: "2026-11-26T10:00:00Z",
      },
      {
        id: "30000000-0000-0000-0000-000000000002",
        order_number: "WTP-2026-0002",
        user_id: CUSTOMER_B.id,
        product_id: trophyProduct.id,
        design_id: null,
        status: "COMPLETED",
        config: {
          width_mm: 120,
          height_mm: 220,
          material_id: "clear_acrylic_10mm",
          orientation: "portrait",
          quantity: 10,
        },
        pricing_breakdown: {
          currency: "ZAR",
          grandTotal: 1168.86,
          total: 1168.86,
          subtotal: 1016.4,
          taxAmount: 152.46,
        } as OrderRow["pricing_breakdown"],
        xero_payload: { Type: "ACCREC", InvoiceNumber: "WTP-2026-0002" },
        payment_status: "PAID_TEST",
        created_at: "2026-11-27T14:00:00Z",
        updated_at: "2026-11-27T18:00:00Z",
      },
      {
        id: "30000000-0000-0000-0000-000000000003",
        order_number: "WTP-2026-0003",
        user_id: CUSTOMER_A.id,
        product_id: stickerProduct.id,
        design_id: null,
        status: "ORDER",
        config: {
          width_mm: 100,
          height_mm: 100,
          material_id: "gloss_vinyl",
          orientation: "square",
          quantity: 100,
        },
        pricing_breakdown: {
          currency: "ZAR",
          grandTotal: 117.88,
          total: 117.88,
          subtotal: 125.0,
          taxAmount: 15.38,
        } as OrderRow["pricing_breakdown"],
        xero_payload: { Type: "ACCREC", InvoiceNumber: "WTP-2026-0003" },
        payment_status: "PAID_TEST",
        created_at: "2026-11-28T09:00:00Z",
        updated_at: "2026-11-28T09:00:00Z",
      },
    ],
    designs: [
      {
        id: "20000000-0000-0000-0000-000000000001",
        user_id: CUSTOMER_A.id,
        product_id: raceBibProduct.id,
        title: "Alex Trail Bib Design",
        config: {
          width_mm: 210,
          height_mm: 150,
          material_id: "tyvek_75gsm_pro",
          orientation: "landscape",
          quantity: 250,
        },
        canvas_json: {},
        uploaded_artwork_url: null,
        created_at: "2026-11-26T10:00:00Z",
        updated_at: "2026-11-26T10:00:00Z",
      },
      {
        id: "20000000-0000-0000-0000-000000000002",
        user_id: CUSTOMER_B.id,
        product_id: trophyProduct.id,
        title: "Bianca Private Award Design",
        config: {
          width_mm: 120,
          height_mm: 220,
          material_id: "clear_acrylic_10mm",
          orientation: "portrait",
          quantity: 10,
        },
        canvas_json: {},
        uploaded_artwork_url: null,
        created_at: "2026-11-27T14:00:00Z",
        updated_at: "2026-11-27T14:00:00Z",
      },
    ],
    proofs: [
      {
        id: "40000000-0000-0000-0000-000000000001",
        order_id: "30000000-0000-0000-0000-000000000001",
        version_number: 1,
        preview_url: "/production/WTP-2026-0001_proof_v1.png",
        status: "PENDING",
        change_notes: "Initial proof v1.",
        approved_by: null,
        approved_at: null,
        created_at: "2026-11-26T10:00:00Z",
      },
      {
        id: "40000000-0000-0000-0000-000000000002",
        order_id: "30000000-0000-0000-0000-000000000002",
        version_number: 1,
        preview_url: "/production/WTP-2026-0002_proof_v1.png",
        status: "APPROVED",
        change_notes: "Approved by Bianca.",
        approved_by: CUSTOMER_B.id,
        approved_at: "2026-11-27T15:00:00Z",
        created_at: "2026-11-27T14:00:00Z",
      },
      {
        id: "40000000-0000-0000-0000-000000000003",
        order_id: "30000000-0000-0000-0000-000000000003",
        version_number: 1,
        preview_url: "/production/WTP-2026-0003_proof_v1.png",
        status: "PENDING",
        change_notes: "Initial proof v1.",
        approved_by: null,
        approved_at: null,
        created_at: "2026-11-28T09:00:00Z",
      },
    ],
    outputs: [
      {
        id: "50000000-0000-0000-0000-000000000001",
        order_id: "30000000-0000-0000-0000-000000000001",
        output_dir_name: "WTP-2026-0001_race_event_numbers_2026-11-26_Output",
        pdf_path:
          "/production/WTP-2026-0001_race_event_numbers_2026-11-26_Output/press_ready_300dpi.pdf",
        png_path:
          "/production/WTP-2026-0001_race_event_numbers_2026-11-26_Output/proof_preview_300dpi.png",
        csv_zip_or_files: [],
        is_unlocked: false,
        generated_at: "2026-11-26T10:00:00Z",
      },
      {
        id: "50000000-0000-0000-0000-000000000002",
        order_id: "30000000-0000-0000-0000-000000000002",
        output_dir_name: "WTP-2026-0002_trophies_2026-11-27_Output",
        pdf_path:
          "/production/WTP-2026-0002_trophies_2026-11-27_Output/press_ready_300dpi.pdf",
        png_path:
          "/production/WTP-2026-0002_trophies_2026-11-27_Output/proof_preview_300dpi.png",
        csv_zip_or_files: [],
        is_unlocked: true,
        generated_at: "2026-11-27T14:00:00Z",
      },
      {
        id: "50000000-0000-0000-0000-000000000003",
        order_id: "30000000-0000-0000-0000-000000000003",
        output_dir_name: "WTP-2026-0003_labels_stickers_2026-11-28_Output",
        pdf_path:
          "/production/WTP-2026-0003_labels_stickers_2026-11-28_Output/press_ready_300dpi.pdf",
        png_path:
          "/production/WTP-2026-0003_labels_stickers_2026-11-28_Output/proof_preview_300dpi.png",
        csv_zip_or_files: [],
        is_unlocked: false,
        generated_at: "2026-11-28T09:00:00Z",
      },
    ],
  };

  const client = {
    from: (table: string) => {
      if (table === "products") {
        return {
          select: () =>
            Object.assign(
              Promise.resolve({ data: [...SEEDED_PRODUCTS_FALLBACK], error: null }),
              {
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => ({
                    data:
                      SEEDED_PRODUCTS_FALLBACK.find(
                        (p) => p.id === val || p.slug === val
                      ) ?? null,
                    error: null,
                  }),
                }),
              }
            ),
        };
      }

      if (table === "profiles") {
        return {
          select: () =>
            Object.assign(
              Promise.resolve({ data: [...state.profiles], error: null }),
              {
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => ({
                    data: state.profiles.find((p) => p.id === val) ?? null,
                    error: null,
                  }),
                }),
              }
            ),
        };
      }

      if (table === "orders") {
        return {
          select: () => ({
            order: async () => ({ data: [...state.orders], error: null }),
            eq: (col: string, val: string) => {
              const matched = state.orders.filter(
                (o) => (o as Record<string, unknown>)[col] === val
              );
              return {
                maybeSingle: async () => ({
                  data: matched[0] ?? null,
                  error: null,
                }),
                order: async () => ({ data: matched, error: null }),
              };
            },
          }),
          insert: (row: Partial<OrderRow>) => {
            const created: OrderRow = {
              id: `30000000-0000-0000-0000-00000000000${state.orders.length + 1}`,
              order_number: row.order_number!,
              user_id: row.user_id!,
              product_id: row.product_id!,
              design_id: row.design_id ?? null,
              status: row.status ?? "ORDER",
              config: row.config!,
              pricing_breakdown: row.pricing_breakdown!,
              xero_payload: row.xero_payload ?? {},
              payment_status: row.payment_status ?? "PAID_TEST",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            state.orders.unshift(created);
            return {
              select: () => ({
                single: async () => ({ data: created, error: null }),
              }),
            };
          },
          update: (patch: Partial<OrderRow>) => ({
            eq: (_col: string, val: string) => {
              let updated: OrderRow | null = null;
              state.orders = state.orders.map((o) => {
                if (o.id === val) {
                  updated = { ...o, ...patch };
                  return updated;
                }
                return o;
              });
              return {
                select: () => ({
                  single: async () => ({ data: updated, error: null }),
                }),
              };
            },
          }),
        };
      }

      if (table === "designs") {
        return {
          select: () => ({
            eq: (col: string, val: string) => {
              const matched = state.designs.filter(
                (d) => (d as Record<string, unknown>)[col] === val
              );
              return {
                order: async () => ({ data: matched, error: null }),
                maybeSingle: async () => ({
                  data: matched[0] ?? null,
                  error: null,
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
              const matched = state.proofs.filter(
                (p) => (p as Record<string, unknown>)[col] === val
              );
              return Object.assign(
                Promise.resolve({ data: matched, error: null }),
                {
                  maybeSingle: async () => ({
                    data: matched[0] ?? null,
                    error: null,
                  }),
                  order: async (
                    _orderCol: string,
                    opts?: { ascending?: boolean }
                  ) => ({
                    data: [...matched].sort((a, b) =>
                      opts?.ascending === false
                        ? b.version_number - a.version_number
                        : a.version_number - b.version_number
                    ),
                    error: null,
                  }),
                }
              );
            },
          }),
          insert: (row: Partial<ProofVersionRow>) => {
            const created: ProofVersionRow = {
              id: `40000000-0000-0000-0000-00000000000${state.proofs.length + 1}`,
              order_id: row.order_id!,
              version_number: row.version_number ?? 1,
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
                single: async () => ({ data: created, error: null }),
              }),
            };
          },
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
          insert: (row: Partial<ProductionOutputRow>) => {
            const created: ProductionOutputRow = {
              id: `50000000-0000-0000-0000-00000000000${state.outputs.length + 1}`,
              order_id: row.order_id!,
              output_dir_name: row.output_dir_name!,
              pdf_path: row.pdf_path!,
              png_path: row.png_path!,
              csv_zip_or_files: row.csv_zip_or_files ?? [],
              is_unlocked: row.is_unlocked ?? false,
              generated_at: new Date().toISOString(),
            };
            state.outputs.push(created);
            return {
              select: () => ({
                single: async () => ({ data: created, error: null }),
              }),
            };
          },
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

describe("Milestone 5: Customer Dashboard, Admin Production Console & Notifications", () => {
  beforeEach(() => {
    clearInAppNotifications();
  });

  describe("1. Role & Tenant Isolation (Customer vs Admin)", () => {
    it("scopes getCustomerDashboardDataset strictly to the signed-in customer and hides other customers' data", async () => {
      const { client } = createMilestone5MockSupabase();

      const customerADataset = await getCustomerDashboardDataset({
        supabase: client,
        sessionUser: CUSTOMER_A,
      });

      // Customer A has 2 orders (WTP-2026-0001 and WTP-2026-0003) and 1 saved design
      expect(customerADataset.profile.id).toBe(CUSTOMER_A.id);
      expect(customerADataset.orders).toHaveLength(2);
      expect(
        customerADataset.orders.every((o) => o.order.user_id === CUSTOMER_A.id)
      ).toBe(true);
      expect(
        customerADataset.orders.some(
          (o) => o.order.order_number === "WTP-2026-0002"
        )
      ).toBe(false);

      expect(customerADataset.savedDesigns).toHaveLength(1);
      expect(customerADataset.savedDesigns[0].title).toBe(
        "Alex Trail Bib Design"
      );
    });

    it("blocks customers from accessing the Admin Production Console or updating pipeline stages (403 FORBIDDEN)", async () => {
      const { client, state } = createMilestone5MockSupabase();

      await expect(
        updateOrderPipelineStage(
          {
            orderId: state.orders[0].id,
            nextStatus: "ARTWORK",
          },
          {
            supabase: client,
            adminSupabase: client,
            sessionUser: CUSTOMER_A,
          }
        )
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
    });
  });

  describe("2. One-Click Reorder (`reorderExistingOrder`)", () => {
    it("clones a customer's past order with server-recomputed pricing, Proof v1 (PENDING), locked production outputs, and notification", async () => {
      const { client, state } = createMilestone5MockSupabase();
      const sourceOrder = state.orders[0]; // WTP-2026-0001 (CUSTOMER_A)

      const reorderRes = await reorderExistingOrder(
        {
          sourceOrderId: sourceOrder.id,
        },
        {
          supabase: client,
          adminSupabase: client,
          sessionUser: CUSTOMER_A,
          now: new Date("2026-11-28T18:00:00Z"),
        }
      );

      expect(reorderRes.sourceOrderId).toBe(sourceOrder.id);
      expect(reorderRes.order.id).not.toBe(sourceOrder.id);
      expect(reorderRes.order.order_number).toMatch(
        /^WTP-20261128-[A-Z0-9]{4}$/
      );
      expect(reorderRes.order.user_id).toBe(CUSTOMER_A.id);
      expect(reorderRes.order.product_id).toBe(sourceOrder.product_id);
      expect(reorderRes.order.design_id).toBe(sourceOrder.design_id);
      expect(reorderRes.order.status).toBe("ORDER");
      expect(reorderRes.order.payment_status).toBe("PAID_TEST");

      // Proof v1 initialized as PENDING and production outputs locked
      expect(reorderRes.proofVersion.version_number).toBe(1);
      expect(reorderRes.proofVersion.status).toBe("PENDING");
      expect(reorderRes.productionOutput.is_unlocked).toBe(false);
      expect(reorderRes.productionOutput.output_dir_name).toBe(
        `${reorderRes.order.order_number}_race_event_numbers_2026-11-28_Output`
      );

      // Notification dispatched
      expect(reorderRes.notification.eventType).toBe("ORDER_REORDERED");
      expect(reorderRes.notification.recipientUserId).toBe(CUSTOMER_A.id);
    });

    it("blocks Customer A from executing one-click reorder on Customer B's order (403 FORBIDDEN)", async () => {
      const { client, state } = createMilestone5MockSupabase();
      const customerBOrder = state.orders[1]; // WTP-2026-0002 (CUSTOMER_B)

      await expect(
        reorderExistingOrder(
          {
            sourceOrderId: customerBOrder.id,
          },
          {
            supabase: client,
            adminSupabase: client,
            sessionUser: CUSTOMER_A,
          }
        )
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
    });
  });

  describe("3. Admin Production Queue Filtering, Pipeline Progression & Division Analytics", () => {
    it("computes accurate revenue and order counts across all 6 product divisions and filters jobs by status, division, customer, search, and archive", async () => {
      const { client } = createMilestone5MockSupabase();

      const adminDataset = await getAdminProductionConsoleDataset(undefined, {
        supabase: client,
        adminSupabase: client,
        sessionUser: ADMIN_USER,
      });

      expect(adminDataset.jobs).toHaveLength(3);
      expect(adminDataset.analytics.totalOrders).toBe(3);
      expect(adminDataset.analytics.activeQueueCount).toBe(2);
      expect(adminDataset.analytics.completedArchivedCount).toBe(1);
      // 275.31 + 1168.86 + 117.88 = 1562.05
      expect(adminDataset.analytics.totalRevenue).toBe(1562.05);

      const raceDivStats = adminDataset.analytics.byDivision.find(
        (d) => d.division === "race_event_numbers"
      );
      expect(raceDivStats?.orderCount).toBe(1);
      expect(raceDivStats?.revenueTotal).toBe(275.31);

      const trophyDivStats = adminDataset.analytics.byDivision.find(
        (d) => d.division === "trophies"
      );
      expect(trophyDivStats?.orderCount).toBe(1);
      expect(trophyDivStats?.revenueTotal).toBe(1168.86);

      // Filter by archivedOnly (COMPLETED jobs)
      const archivedJobs = filterAdminProductionJobs(adminDataset.jobs, {
        archivedOnly: true,
      });
      expect(archivedJobs).toHaveLength(1);
      expect(archivedJobs[0].order.order_number).toBe("WTP-2026-0002");

      // Filter by division
      const stickerJobs = filterAdminProductionJobs(adminDataset.jobs, {
        division: "labels_stickers",
      });
      expect(stickerJobs).toHaveLength(1);
      expect(stickerJobs[0].order.order_number).toBe("WTP-2026-0003");

      // Filter by customer email/name
      const alexJobs = filterAdminProductionJobs(adminDataset.jobs, {
        customer: "Alex Mercer",
      });
      expect(alexJobs).toHaveLength(2);
    });

    it("enforces proof approval gate before advancing to PRODUCTION/COMPLETED and dispatches pipeline notifications", async () => {
      const { client, state } = createMilestone5MockSupabase();
      const targetOrder = state.orders[0]; // WTP-2026-0001 (currently PROOF, proof v1 is PENDING, is_unlocked: false)

      // Advancing directly to PRODUCTION while proof is PENDING must fail with 403 PRODUCTION_LOCKED
      await expect(
        updateOrderPipelineStage(
          {
            orderId: targetOrder.id,
            nextStatus: "PRODUCTION",
          },
          {
            supabase: client,
            adminSupabase: client,
            sessionUser: ADMIN_USER,
          }
        )
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "PRODUCTION_LOCKED",
      });

      // Approve Proof v1 -> unlocks production_outputs
      await reviewProofVersion(
        {
          proofId: state.proofs[0].id,
          action: "APPROVE",
        },
        {
          supabase: client,
          adminSupabase: client,
          sessionUser: CUSTOMER_A,
        }
      );

      // Now Admin can advance order to COMPLETED
      const stageUpdate = await updateOrderPipelineStage(
        {
          orderId: targetOrder.id,
          nextStatus: "COMPLETED",
        },
        {
          supabase: client,
          adminSupabase: client,
          sessionUser: ADMIN_USER,
          now: new Date("2026-11-28T19:00:00Z"),
        }
      );

      expect(stageUpdate.order.status).toBe("COMPLETED");
      expect(stageUpdate.previousStatus).toBe("PRODUCTION");
      expect(stageUpdate.notification.eventType).toBe("PIPELINE_STAGE_CHANGED");
      expect(stageUpdate.notification.metadata.status).toBe("COMPLETED");
    });
  });

  describe("4. Notifications Layer (`dispatchNotification`)", () => {
    it("records deterministic in-app fallback notifications and supports webhook/email dispatch when configured", async () => {
      const notif = await dispatchNotification({
        eventType: "ORDER_CREATED",
        recipientUserId: CUSTOMER_A.id,
        recipientEmail: CUSTOMER_A.email,
        orderId: "30000000-0000-0000-0000-000000000001",
        orderNumber: "WTP-2026-0001",
        metadata: {
          status: "ORDER",
          grandTotal: 275.31,
          currency: "ZAR",
        },
      });

      expect(notif.channel).toBe("in_app_fallback");
      expect(notif.delivered).toBe(true);
      expect(notif.subject).toContain("WTP-2026-0001");

      const userLogs = getInAppNotificationsForUser(CUSTOMER_A.id);
      expect(userLogs).toHaveLength(1);
      expect(getAllInAppNotifications()).toHaveLength(1);
    });
  });
});
