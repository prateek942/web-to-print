import type {
  DesignConfig,
  Orientation,
  PricingBreakdown,
  ProductMaterial,
  ProductRow,
  VolumeDiscountTier,
} from "@/types";

/**
 * Standard reference dimension: 100mm x 100mm = 10,000 mm^2.
 */
export const REFERENCE_WIDTH_MM = 100;
export const REFERENCE_HEIGHT_MM = 100;
export const REFERENCE_AREA_MM2 = REFERENCE_WIDTH_MM * REFERENCE_HEIGHT_MM;

/**
 * Default deterministic volume discount schedule when a product does not specify custom tiers:
 * - 1–49: 0%
 * - 50–99: 10%
 * - 100–249: 18%
 * - 250+: 25%
 */
export const DEFAULT_VOLUME_DISCOUNT_TIERS: readonly VolumeDiscountTier[] = [
  { min_qty: 1, max_qty: 49, discount_pct: 0 },
  { min_qty: 50, max_qty: 99, discount_pct: 10 },
  { min_qty: 100, max_qty: 249, discount_pct: 18 },
  { min_qty: 250, max_qty: null, discount_pct: 25 },
] as const;

export type PricingProductInput = Pick<
  ProductRow,
  | "base_unit_price"
  | "min_width_mm"
  | "max_width_mm"
  | "min_height_mm"
  | "max_height_mm"
  | "materials"
  | "tax_rate_bps"
> & {
  orientations?: readonly Orientation[];
  volume_discounts?: readonly VolumeDiscountTier[];
};

export interface PricingCalculationInput {
  product: PricingProductInput;
  widthMm: number;
  heightMm: number;
  materialKey: string;
  orientation: Orientation;
  quantity: number;
  currency?: string;
}

export class PricingValidationError extends Error {
  public readonly field:
    | "product"
    | "widthMm"
    | "heightMm"
    | "materialKey"
    | "orientation"
    | "quantity";

  constructor(
    field:
      | "product"
      | "widthMm"
      | "heightMm"
      | "materialKey"
      | "orientation"
      | "quantity",
    message: string
  ) {
    super(message);
    this.name = "PricingValidationError";
    this.field = field;
  }
}

export type PricingResult =
  | {
      ok: true;
      data: PricingBreakdown;
    }
  | {
      ok: false;
      error: {
        field: PricingValidationError["field"];
        message: string;
      };
    };

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function resolveMaterial(
  materials: readonly ProductMaterial[],
  materialKey: string
): ProductMaterial | undefined {
  return materials.find(
    (m) => m.id === materialKey || (m.key && m.key === materialKey)
  );
}

export function resolveVolumeDiscountPct(
  tiers: readonly VolumeDiscountTier[] | undefined,
  quantity: number
): number {
  const activeTiers =
    tiers && tiers.length > 0 ? tiers : DEFAULT_VOLUME_DISCOUNT_TIERS;
  let matchedDiscount = 0;

  for (const tier of activeTiers) {
    const meetsMin = quantity >= tier.min_qty;
    const meetsMax = tier.max_qty === null || quantity <= tier.max_qty;
    if (meetsMin && meetsMax && tier.discount_pct > matchedDiscount) {
      matchedDiscount = tier.discount_pct;
    }
  }

  return matchedDiscount;
}

/**
 * Deterministic area multiplier relative to the 100x100mm (10,000 mm^2) reference area.
 * Scales linearly by `(widthMm * heightMm) / 10000`, with a floor of 0.15 so micro-stamps/labels
 * remain bounded and deterministic.
 */
export function computeAreaMultiplier(
  widthMm: number,
  heightMm: number,
  referenceAreaMm2 = REFERENCE_AREA_MM2
): number {
  const areaMm2 = widthMm * heightMm;
  const rawRatio = areaMm2 / referenceAreaMm2;
  return round4(Math.max(0.15, rawRatio));
}

/**
 * Core deterministic pricing calculator used by both the live storefront configurator
 * and server-authoritative order checkout (`POST /api/orders`).
 * Throws `PricingValidationError` when inputs are out of bounds or invalid.
 */
export function calculatePricing(
  input: PricingCalculationInput
): PricingBreakdown {
  const {
    product,
    widthMm,
    heightMm,
    materialKey,
    orientation,
    quantity,
    currency = "ZAR",
  } = input;

  if (!product || typeof product.base_unit_price !== "number" || Number.isNaN(product.base_unit_price)) {
    throw new PricingValidationError(
      "product",
      "A valid product specification is required to calculate pricing."
    );
  }

  if (
    typeof widthMm !== "number" ||
    !Number.isFinite(widthMm) ||
    widthMm < product.min_width_mm ||
    widthMm > product.max_width_mm
  ) {
    throw new PricingValidationError(
      "widthMm",
      `Width ${String(widthMm)}mm must be between ${product.min_width_mm}mm and ${product.max_width_mm}mm.`
    );
  }

  if (
    typeof heightMm !== "number" ||
    !Number.isFinite(heightMm) ||
    heightMm < product.min_height_mm ||
    heightMm > product.max_height_mm
  ) {
    throw new PricingValidationError(
      "heightMm",
      `Height ${String(heightMm)}mm must be between ${product.min_height_mm}mm and ${product.max_height_mm}mm.`
    );
  }

  if (
    typeof quantity !== "number" ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity < 1
  ) {
    throw new PricingValidationError(
      "quantity",
      "Quantity must be a positive integer (1 or greater)."
    );
  }

  if (!materialKey || typeof materialKey !== "string") {
    throw new PricingValidationError(
      "materialKey",
      "A material selection is required."
    );
  }

  const matchedMaterial = resolveMaterial(product.materials, materialKey);
  if (!matchedMaterial) {
    const validKeys = product.materials.map((m) => m.id).join(", ");
    throw new PricingValidationError(
      "materialKey",
      `Invalid material '${materialKey}'. Supported materials: [${validKeys}].`
    );
  }

  const allowedOrientations: readonly Orientation[] =
    product.orientations && product.orientations.length > 0
      ? product.orientations
      : ["portrait", "landscape", "square"];

  if (!orientation || !allowedOrientations.includes(orientation)) {
    throw new PricingValidationError(
      "orientation",
      `Invalid orientation '${String(orientation)}'. Allowed orientations: [${allowedOrientations.join(", ")}].`
    );
  }

  const areaMm2 = round2(widthMm * heightMm);
  const areaMultiplier = computeAreaMultiplier(
    widthMm,
    heightMm,
    REFERENCE_AREA_MM2
  );
  const materialMultiplier = round4(matchedMaterial.price_multiplier);
  const baseUnitPrice = round4(Number(product.base_unit_price));

  const rawUnitPrice = round4(
    baseUnitPrice * areaMultiplier * materialMultiplier
  );

  const volumeDiscountPct = resolveVolumeDiscountPct(
    product.volume_discounts,
    quantity
  );

  const unitPrice = round4(rawUnitPrice * (1 - volumeDiscountPct / 100));
  const subtotal = round2(rawUnitPrice * quantity);
  const taxableAmount = round2(unitPrice * quantity);
  const discountAmount = round2(Math.max(0, subtotal - taxableAmount));
  const taxRateBps = product.tax_rate_bps;
  const taxAmount = round2((taxableAmount * taxRateBps) / 10000);
  const grandTotal = round2(taxableAmount + taxAmount);

  return {
    currency,
    quantity,
    widthMm,
    heightMm,
    areaMm2,
    referenceAreaMm2: REFERENCE_AREA_MM2,
    materialKey: matchedMaterial.id,
    materialName: matchedMaterial.name,
    orientation,
    baseUnitPrice,
    materialMultiplier,
    areaMultiplier,
    rawUnitPrice,
    volumeDiscountPct,
    unitPrice,
    subtotal,
    discountAmount,
    taxableAmount,
    taxRateBps,
    taxAmount,
    grandTotal,
    base_unit_price: baseUnitPrice,
    material_multiplier: materialMultiplier,
    area_multiplier: areaMultiplier,
    raw_unit_price: rawUnitPrice,
    volume_discount_pct: volumeDiscountPct,
    discounted_unit_price: unitPrice,
    discount_amount: discountAmount,
    taxable_amount: taxableAmount,
    tax_rate_bps: taxRateBps,
    tax_amount: taxAmount,
    total: grandTotal,
  };
}

/**
 * Non-throwing wrapper returning a discriminated union (`{ ok: true, data } | { ok: false, error }`)
 * for instant UI feedback in the live configurator.
 */
export function safeCalculatePricing(
  input: PricingCalculationInput
): PricingResult {
  try {
    const data = calculatePricing(input);
    return { ok: true, data };
  } catch (error) {
    if (error instanceof PricingValidationError) {
      return {
        ok: false,
        error: {
          field: error.field,
          message: error.message,
        },
      };
    }
    return {
      ok: false,
      error: {
        field: "product",
        message:
          error instanceof Error ? error.message : "Invalid pricing parameters.",
      },
    };
  }
}

/**
 * Legacy helper signature preserved for compatibility with Milestone 1 callers.
 */
export function calculateProductPricing(
  product: PricingProductInput,
  config: Pick<
    DesignConfig,
    "width_mm" | "height_mm" | "material_id" | "material_key" | "quantity"
  > & {
    orientation?: Orientation;
  },
  currency = "ZAR"
): PricingBreakdown {
  const defaultOrientation: Orientation =
    config.orientation ??
    (product.orientations && product.orientations.length > 0
      ? product.orientations[0]
      : "landscape");

  const materialKey =
    config.material_key ??
    config.material_id ??
    (product.materials[0]?.id ?? "");

  return calculatePricing({
    product,
    widthMm: config.width_mm,
    heightMm: config.height_mm,
    materialKey,
    orientation: defaultOrientation,
    quantity: config.quantity,
    currency,
  });
}
