import { describe, expect, it } from "vitest";
import {
  calculatePricing,
  DEFAULT_VOLUME_DISCOUNT_TIERS,
  PricingValidationError,
  REFERENCE_AREA_MM2,
  safeCalculatePricing,
  type PricingProductInput,
} from "@/lib/pricing";
import { processServerAuthoritativeOrderCheckout } from "@/lib/orders/service";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import type { Database, OrderRow, ProductionOutputRow, ProofVersionRow, SessionUser } from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

const TEST_STICKER_PRODUCT: PricingProductInput = {
  base_unit_price: 2.0,
  min_width_mm: 20,
  max_width_mm: 300,
  min_height_mm: 20,
  max_height_mm: 300,
  materials: [
    { id: "gloss_vinyl", name: "Gloss White Vinyl", price_multiplier: 1.0 },
    { id: "matte_vinyl", name: "Matte White Vinyl", price_multiplier: 1.05 },
    {
      id: "holographic_vinyl",
      name: "Holographic Vinyl",
      price_multiplier: 1.35,
    },
  ],
  orientations: ["portrait", "landscape", "square"],
  volume_discounts: [...DEFAULT_VOLUME_DISCOUNT_TIERS],
  tax_rate_bps: 1500, // 15.00%
};

describe("Shared Deterministic Pricing Calculator", () => {
  describe("Dimension, Material, Orientation & Quantity Validation", () => {
    it("rejects widthMm below min_width_mm or above max_width_mm with clear error", () => {
      expect(() =>
        calculatePricing({
          product: TEST_STICKER_PRODUCT,
          widthMm: 10,
          heightMm: 100,
          materialKey: "gloss_vinyl",
          orientation: "square",
          quantity: 10,
        })
      ).toThrowError(PricingValidationError);

      const tooWide = safeCalculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 350,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "landscape",
        quantity: 10,
      });

      expect(tooWide.ok).toBe(false);
      if (!tooWide.ok) {
        expect(tooWide.error.field).toBe("widthMm");
        expect(tooWide.error.message).toContain("between 20mm and 300mm");
      }
    });

    it("rejects heightMm below min_height_mm or above max_height_mm", () => {
      const tooShort = safeCalculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 15,
        materialKey: "gloss_vinyl",
        orientation: "landscape",
        quantity: 10,
      });

      expect(tooShort.ok).toBe(false);
      if (!tooShort.ok) {
        expect(tooShort.error.field).toBe("heightMm");
        expect(tooShort.error.message).toContain("between 20mm and 300mm");
      }
    });

    it("rejects non-integer, zero, negative, or NaN quantities", () => {
      for (const invalidQty of [0, -5, 12.5, Number.NaN]) {
        const res = safeCalculatePricing({
          product: TEST_STICKER_PRODUCT,
          widthMm: 100,
          heightMm: 100,
          materialKey: "gloss_vinyl",
          orientation: "square",
          quantity: invalidQty,
        });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.field).toBe("quantity");
        }
      }
    });

    it("rejects unknown materialKey and disallowed orientation", () => {
      const badMaterial = safeCalculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "titanium_foil",
        orientation: "square",
        quantity: 10,
      });

      expect(badMaterial.ok).toBe(false);
      if (!badMaterial.ok) {
        expect(badMaterial.error.field).toBe("materialKey");
      }

      const portraitOnlyProduct: PricingProductInput = {
        ...TEST_STICKER_PRODUCT,
        orientations: ["portrait"],
      };

      const badOrientation = safeCalculatePricing({
        product: portraitOnlyProduct,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "landscape",
        quantity: 10,
      });

      expect(badOrientation.ok).toBe(false);
      if (!badOrientation.ok) {
        expect(badOrientation.error.field).toBe("orientation");
      }
    });
  });

  describe("Area Scaling & Material Multiplier Determinism", () => {
    it("uses 100x100mm (10,000 mm^2) as reference area (areaMultiplier = 1.0)", () => {
      const result = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 1,
      });

      expect(result.referenceAreaMm2).toBe(REFERENCE_AREA_MM2);
      expect(result.areaMm2).toBe(10000);
      expect(result.areaMultiplier).toBe(1.0);
      expect(result.materialMultiplier).toBe(1.0);
      expect(result.rawUnitPrice).toBe(2.0);
    });

    it("scales area deterministically for 200x100mm (2.0x reference area) and applies material multiplier", () => {
      const result = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 200,
        heightMm: 100,
        materialKey: "holographic_vinyl", // 1.35x
        orientation: "landscape",
        quantity: 10,
      });

      // baseUnitPrice (2.0) * areaMultiplier (2.0) * materialMultiplier (1.35) = 5.4
      expect(result.areaMultiplier).toBe(2.0);
      expect(result.materialMultiplier).toBe(1.35);
      expect(result.rawUnitPrice).toBe(5.4);
      expect(result.unitPrice).toBe(5.4);
      expect(result.subtotal).toBe(54.0);
    });
  });

  describe("Volume Discount Thresholds & Tax Basis-Points Math", () => {
    it("applies 0% discount for 1–49, 10% for 50–99, 18% for 100–249, and 25% for 250+", () => {
      // 100x100mm gloss_vinyl => rawUnitPrice = 2.00
      const tier1 = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 49,
      });
      expect(tier1.volumeDiscountPct).toBe(0);
      expect(tier1.unitPrice).toBe(2.0);
      expect(tier1.subtotal).toBe(98.0);
      expect(tier1.discountAmount).toBe(0);
      expect(tier1.taxableAmount).toBe(98.0);
      expect(tier1.taxAmount).toBe(14.7);
      expect(tier1.grandTotal).toBe(112.7);

      const tier2 = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 50,
      });
      expect(tier2.volumeDiscountPct).toBe(10);
      expect(tier2.unitPrice).toBe(1.8);
      expect(tier2.subtotal).toBe(100.0);
      expect(tier2.discountAmount).toBe(10.0);
      expect(tier2.taxableAmount).toBe(90.0);
      expect(tier2.taxAmount).toBe(13.5);
      expect(tier2.grandTotal).toBe(103.5);

      const tier3 = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 100,
      });
      expect(tier3.volumeDiscountPct).toBe(18);
      expect(tier3.unitPrice).toBe(1.64);
      expect(tier3.subtotal).toBe(200.0);
      expect(tier3.discountAmount).toBe(36.0);
      expect(tier3.taxableAmount).toBe(164.0);
      expect(tier3.taxAmount).toBe(24.6);
      expect(tier3.grandTotal).toBe(188.6);

      const tier4 = calculatePricing({
        product: TEST_STICKER_PRODUCT,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 250,
      });
      expect(tier4.volumeDiscountPct).toBe(25);
      expect(tier4.unitPrice).toBe(1.5);
      expect(tier4.subtotal).toBe(500.0);
      expect(tier4.discountAmount).toBe(125.0);
      expect(tier4.taxableAmount).toBe(375.0);
      expect(tier4.taxAmount).toBe(56.25);
      expect(tier4.grandTotal).toBe(431.25);
    });
  });

  describe("Server-Authoritative Order Checkout (Tamper Resistance)", () => {
    it("ignores forged client prices/discounts and initializes order, proof_versions v1, and locked production_outputs", async () => {
      const seededStickerProduct = SEEDED_PRODUCTS_FALLBACK[0];
      const captured: {
        order: Record<string, unknown> | null;
        proof: Record<string, unknown> | null;
        output: Record<string, unknown> | null;
      } = {
        order: null,
        proof: null,
        output: null,
      };

      const mockSupabase = {
        from: (table: string) => {
          if (table === "products") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: seededStickerProduct,
                    error: null,
                  }),
                }),
              }),
            };
          }

          if (table === "orders") {
            return {
              insert: (row: Record<string, unknown>) => {
                captured.order = row;
                return {
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: "30000000-0000-0000-0000-000000000099",
                        ...row,
                        created_at: "2026-11-28T10:00:00Z",
                        updated_at: "2026-11-28T10:00:00Z",
                      } as unknown as OrderRow,
                      error: null,
                    }),
                  }),
                };
              },
            };
          }

          if (table === "proof_versions") {
            return {
              insert: (row: Record<string, unknown>) => {
                captured.proof = row;
                return {
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: "40000000-0000-0000-0000-000000000099",
                        ...row,
                        created_at: "2026-11-28T10:00:00Z",
                      } as unknown as ProofVersionRow,
                      error: null,
                    }),
                  }),
                };
              },
            };
          }

          if (table === "production_outputs") {
            return {
              insert: (row: Record<string, unknown>) => {
                captured.output = row;
                return {
                  select: () => ({
                    single: async () => ({
                      data: {
                        id: "50000000-0000-0000-0000-000000000099",
                        ...row,
                        generated_at: "2026-11-28T10:00:00Z",
                      } as unknown as ProductionOutputRow,
                      error: null,
                    }),
                  }),
                };
              },
            };
          }

          throw new Error(`Unexpected table: ${table}`);
        },
      } as unknown as SupabaseClient<Database>;

      const sessionUser: SessionUser = {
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

      // Client sends a forged payload claiming 0.01 grandTotal and 99% discount
      const tamperedRequest = {
        productId: seededStickerProduct.id,
        widthMm: 100,
        heightMm: 100,
        materialKey: "gloss_vinyl",
        orientation: "square",
        quantity: 100,
        unitPrice: 0.0001,
        discountAmount: 9999,
        grandTotal: 0.01,
        pricingBreakdown: {
          grandTotal: 0.01,
          volumeDiscountPct: 99,
        },
      };

      const checkoutResult = await processServerAuthoritativeOrderCheckout(
        tamperedRequest,
        {
          supabase: mockSupabase,
          adminSupabase: mockSupabase,
          sessionUser,
          now: new Date("2026-11-28T12:00:00Z"),
        }
      );

      // Server-recomputed breakdown for 100 units of 100x100mm gloss_vinyl (base 1.25, 18% tier discount, 15% tax):
      // rawUnitPrice = 1.25, unitPrice = 1.025, subtotal = 125.00, taxableAmount = 102.50, tax = 15.38, grandTotal = 117.88
      expect(checkoutResult.pricingBreakdown.unitPrice).toBe(1.025);
      expect(checkoutResult.pricingBreakdown.volumeDiscountPct).toBe(18);
      expect(checkoutResult.pricingBreakdown.taxableAmount).toBe(102.5);
      expect(checkoutResult.pricingBreakdown.taxAmount).toBe(15.38);
      expect(checkoutResult.pricingBreakdown.grandTotal).toBe(117.88);
      expect(checkoutResult.pricingBreakdown.grandTotal).not.toBe(0.01);

      expect(captured.order).not.toBeNull();
      expect(captured.order?.payment_status).toBe("PAID_TEST");

      expect(captured.proof?.version_number).toBe(1);
      expect(captured.proof?.status).toBe("PENDING");

      expect(captured.output?.is_unlocked).toBe(false);
      expect(String(captured.output?.output_dir_name)).toMatch(
        /^WTP-20261128-[A-Z0-9]{4}_labels_stickers_2026-11-28_Output$/
      );
    });
  });
});
