import { describe, expect, it } from "vitest";
import {
  AuthError,
  getSessionUser,
  handleAuthErrorResponse,
  requireRole,
} from "@/lib/supabase/auth";
import { calculateProductPricing } from "@/lib/pricing";
import {
  buildProductionOutputManifest,
  computePrintCanvasDimensions,
} from "@/lib/print-engine";
import type { Database, ProfileRow } from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

function createMockSupabaseClient(options: {
  authUser: { id: string; email: string } | null;
  profile: ProfileRow | null;
}): SupabaseClient<Database> {
  return {
    auth: {
      getUser: async () => ({
        data: {
          user: options.authUser
            ? {
                id: options.authUser.id,
                email: options.authUser.email,
                created_at: "2026-11-28T00:00:00Z",
                updated_at: "2026-11-28T00:00:00Z",
                user_metadata: {},
              }
            : null,
        },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: options.profile,
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient<Database>;
}

describe("Supabase Server Auth & Role Guards", () => {
  it("returns null from getSessionUser when unauthenticated", async () => {
    const supabase = createMockSupabaseClient({
      authUser: null,
      profile: null,
    });

    const user = await getSessionUser({ supabase });
    expect(user).toBeNull();
  });

  it("blocks unauthenticated users on protected routes with 401 UNAUTHENTICATED", async () => {
    const supabase = createMockSupabaseClient({
      authUser: null,
      profile: null,
    });

    await expect(requireRole("customer", { supabase })).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("blocks customer users from admin endpoints with 403 FORBIDDEN", async () => {
    const customerProfile: ProfileRow = {
      id: "00000000-0000-0000-0000-000000000002",
      email: "customer@webtoprint.local",
      full_name: "Alex Mercer",
      role: "customer",
      created_at: "2026-11-28T00:00:00Z",
      updated_at: "2026-11-28T00:00:00Z",
    };

    const supabase = createMockSupabaseClient({
      authUser: {
        id: customerProfile.id,
        email: customerProfile.email,
      },
      profile: customerProfile,
    });

    await expect(requireRole("admin", { supabase })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });

    try {
      await requireRole("admin", { supabase });
    } catch (err) {
      const response = handleAuthErrorResponse(err);
      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error.code).toBe("FORBIDDEN");
    }
  });

  it("allows admin users on admin-protected endpoints", async () => {
    const adminProfile: ProfileRow = {
      id: "00000000-0000-0000-0000-000000000001",
      email: "admin@webtoprint.local",
      full_name: "Platform Admin",
      role: "admin",
      created_at: "2026-11-28T00:00:00Z",
      updated_at: "2026-11-28T00:00:00Z",
    };

    const supabase = createMockSupabaseClient({
      authUser: {
        id: adminProfile.id,
        email: adminProfile.email,
      },
      profile: adminProfile,
    });

    const user = await requireRole("admin", { supabase });
    expect(user.role).toBe("admin");
    expect(user.email).toBe("admin@webtoprint.local");
  });
});

describe("Pricing & Print Engine", () => {
  it("calculates volume discounts and tax accurately", () => {
    const breakdown = calculateProductPricing(
      {
        base_unit_price: 1.0,
        min_width_mm: 50,
        max_width_mm: 200,
        min_height_mm: 50,
        max_height_mm: 200,
        materials: [
          { id: "gloss_vinyl", name: "Gloss Vinyl", price_multiplier: 1.0 },
        ],
        volume_discounts: [
          { min_qty: 1, max_qty: 99, discount_pct: 0 },
          { min_qty: 100, max_qty: null, discount_pct: 20 },
        ],
        tax_rate_bps: 1500,
      },
      {
        width_mm: 100,
        height_mm: 100,
        material_id: "gloss_vinyl",
        quantity: 100,
      }
    );

    expect(breakdown.volume_discount_pct).toBe(20);
    expect(breakdown.discounted_unit_price).toBe(0.8);
    expect(breakdown.subtotal).toBe(100.0);
    expect(breakdown.discountAmount).toBe(20.0);
    expect(breakdown.taxableAmount).toBe(80.0);
    expect(breakdown.tax_amount).toBe(12.0);
    expect(breakdown.total).toBe(92.0);
  });

  it("computes bleed, trim, safe zone, and DPI pixel dimensions", () => {
    const dims = computePrintCanvasDimensions(
      {
        bleed_mm: 3,
        dpi: 300,
        printable_zone: { safe_margin_mm: 5 },
      },
      { width_mm: 210, height_mm: 150 }
    );

    expect(dims.totalWidthMm).toBe(216);
    expect(dims.totalHeightMm).toBe(156);
    expect(dims.safeWidthMm).toBe(200);
    expect(dims.safeHeightMm).toBe(140);
    expect(dims.totalWidthPx).toBe(2551);
    expect(dims.totalHeightPx).toBe(1843);

    const manifest = buildProductionOutputManifest({
      orderNumber: "WTP-2026-0001",
      division: "race_event_numbers",
      product: {
        bleed_mm: 3,
        dpi: 300,
        printable_zone: { safe_margin_mm: 5 },
      },
      config: {
        width_mm: 210,
        height_mm: 150,
        material_id: "tyvek_75gsm_pro",
        orientation: "landscape",
        quantity: 250,
        variable_data: {
          enabled: true,
          start_number: 1001,
          end_number: 1250,
        },
      },
      dateStamp: "20261128",
    });

    expect(manifest.outputDirName).toBe(
      "WTP-2026-0001_race_event_numbers_20261128"
    );
    expect(manifest.csvZipOrFiles).toHaveLength(2);
    expect(manifest.csvZipOrFiles[0].type).toBe("csv");
  });
});
