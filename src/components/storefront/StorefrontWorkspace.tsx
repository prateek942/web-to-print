"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  Cpu,
  FileCheck2,
  Filter,
  Layers,
  Lock,
  Printer,
  Ruler,
  ShieldCheck,
  Sparkles,
  Tag,
  AlertTriangle,
  ArrowUpRight,
} from "lucide-react";
import {
  DIVISION_CATALOG_META,
  PRINT_GALLERY_SAMPLES,
} from "@/lib/catalog/divisions";
import {
  DEFAULT_VOLUME_DISCOUNT_TIERS,
  REFERENCE_HEIGHT_MM,
  REFERENCE_WIDTH_MM,
  safeCalculatePricing,
} from "@/lib/pricing";
import { computePrintCanvasDimensions } from "@/lib/print-engine";
import {
  PRODUCT_DIVISIONS,
  type Orientation,
  type ProductDivision,
  type ProductRow,
  type SessionUser,
} from "@/types";

export interface StorefrontWorkspaceProps {
  products: readonly ProductRow[];
  sessionUser: Pick<SessionUser, "id" | "email" | "fullName" | "role"> | null;
}

interface OrderConfirmationState {
  orderId: string;
  orderNumber: string;
  paymentStatus: string;
  proofStatus: string;
  proofVersionNumber: number;
  outputDirName: string;
  isUnlocked: boolean;
  grandTotal: number;
  currency: string;
  xeroInvoiceNumber: string;
}

const PRESET_QUANTITIES = [25, 50, 100, 250, 500] as const;

export function StorefrontWorkspace({
  products,
  sessionUser,
}: StorefrontWorkspaceProps) {
  const [selectedDivision, setSelectedDivision] =
    useState<ProductDivision>("labels_stickers");
  const [galleryFilter, setGalleryFilter] = useState<ProductDivision | "ALL">(
    "ALL"
  );

  // Resolve active product for selected division
  const activeProduct = useMemo(() => {
    return (
      products.find((p) => p.division === selectedDivision) ?? products[0]
    );
  }, [products, selectedDivision]);

  const divisionMeta = DIVISION_CATALOG_META[activeProduct.division];

  // Configurator form states
  const [widthMm, setWidthMm] = useState<number>(divisionMeta.defaultWidthMm);
  const [heightMm, setHeightMm] = useState<number>(
    divisionMeta.defaultHeightMm
  );
  const [materialKey, setMaterialKey] = useState<string>(
    activeProduct.materials[0]?.id ?? ""
  );
  const [orientation, setOrientation] = useState<Orientation>(
    activeProduct.orientations[0] ?? "landscape"
  );
  const [quantity, setQuantity] = useState<number>(100);
  const [variableDataEnabled, setVariableDataEnabled] =
    useState<boolean>(false);
  const [startNumber, setStartNumber] = useState<number>(1001);
  const [customerNotes, setCustomerNotes] = useState<string>("");

  // Checkout submission state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [orderConfirmation, setOrderConfirmation] =
    useState<OrderConfirmationState | null>(null);

  // Synchronize configurator defaults when switching division tile
  function handleSelectDivision(division: ProductDivision) {
    setSelectedDivision(division);
    setOrderConfirmation(null);
    setCheckoutError(null);

    const nextProduct =
      products.find((p) => p.division === division) ?? products[0];
    const nextMeta = DIVISION_CATALOG_META[nextProduct.division];

    const clampedW = Math.min(
      nextProduct.max_width_mm,
      Math.max(nextProduct.min_width_mm, nextMeta.defaultWidthMm)
    );
    const clampedH = Math.min(
      nextProduct.max_height_mm,
      Math.max(nextProduct.min_height_mm, nextMeta.defaultHeightMm)
    );

    setWidthMm(clampedW);
    setHeightMm(clampedH);
    setMaterialKey(nextProduct.materials[0]?.id ?? "");
    setOrientation(nextProduct.orientations[0] ?? "landscape");
    setVariableDataEnabled(
      division === "race_event_numbers" || division === "mtb_boards"
    );
  }

  // Live deterministic pricing calculation
  const pricingResult = useMemo(() => {
    return safeCalculatePricing({
      product: activeProduct,
      widthMm,
      heightMm,
      materialKey,
      orientation,
      quantity,
      currency: "ZAR",
    });
  }, [
    activeProduct,
    widthMm,
    heightMm,
    materialKey,
    orientation,
    quantity,
  ]);

  // Live print canvas dimensions (trim, bleed, safe zone, DPI pixels)
  const canvasDimensions = useMemo(() => {
    const safeW = Number.isFinite(widthMm) && widthMm > 0 ? widthMm : 100;
    const safeH = Number.isFinite(heightMm) && heightMm > 0 ? heightMm : 100;
    return computePrintCanvasDimensions(activeProduct, {
      width_mm: safeW,
      height_mm: safeH,
    });
  }, [activeProduct, widthMm, heightMm]);

  const activeTiers =
    activeProduct.volume_discounts && activeProduct.volume_discounts.length > 0
      ? activeProduct.volume_discounts
      : DEFAULT_VOLUME_DISCOUNT_TIERS;

  const filteredGallery = useMemo(() => {
    if (galleryFilter === "ALL") {
      return PRINT_GALLERY_SAMPLES;
    }
    return PRINT_GALLERY_SAMPLES.filter((item) => item.division === galleryFilter);
  }, [galleryFilter]);

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCheckoutError(null);
    setOrderConfirmation(null);

    if (!pricingResult.ok) {
      setCheckoutError(pricingResult.error.message);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          productId: activeProduct.id,
          productSlug: activeProduct.slug,
          widthMm,
          heightMm,
          materialKey,
          orientation,
          quantity,
          customerNotes: customerNotes.trim() || undefined,
          variableData: variableDataEnabled
            ? {
                enabled: true,
                start_number: startNumber,
                end_number: startNumber + quantity - 1,
              }
            : undefined,
        }),
      });

      const payload = await response.json();

      if (!response.ok) {
        setCheckoutError(
          payload?.error?.message ??
            `Checkout failed with status ${response.status}.`
        );
        return;
      }

      setOrderConfirmation({
        orderId: payload.order.id,
        orderNumber: payload.order.order_number,
        paymentStatus: payload.order.payment_status,
        proofStatus: payload.proofVersion.status,
        proofVersionNumber: payload.proofVersion.version_number,
        outputDirName: payload.productionOutput.output_dir_name,
        isUnlocked: payload.productionOutput.is_unlocked,
        grandTotal: payload.pricingBreakdown.grandTotal,
        currency: payload.pricingBreakdown.currency,
        xeroInvoiceNumber: payload.xeroPayload.InvoiceNumber,
      });
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : "Network error submitting order checkout."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#18181B]">
      {/* Top Industrial Specification Telemetry Bar */}
      <div className="border-b border-[#D6D1C7] bg-[#18181B] px-4 py-2 text-xs text-[#E4E0D8]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 font-mono">
          <div className="flex items-center gap-3">
            <span className="inline-block h-2 w-2 rounded-full bg-[#EA580C]" />
            <span>PLANT-01 // CAPE TOWN PRECISION WEB-TO-PRINT FOUNDRY</span>
            <span className="hidden text-[#A19D95] md:inline">
              | ISO-12647 CMYK PREFLIGHT • 300/600 DPI
            </span>
          </div>
          <div className="flex items-center gap-4">
            {sessionUser ? (
              <span className="text-[#A7F3D0]">
                AUTH: {sessionUser.email} [{sessionUser.role.toUpperCase()}]
              </span>
            ) : (
              <span className="text-[#FDBA74]">
                SESSION: GUEST CONFIGURATOR (SIGN IN FOR LIVE CHECKOUT)
              </span>
            )}
            <Link
              href="/design"
              className="underline decoration-[#EA580C] underline-offset-4 hover:text-white"
            >
              Artwork Designer Studio (/design)
            </Link>
            <Link
              href="/dashboard"
              className="underline decoration-[#EA580C] underline-offset-4 hover:text-white"
            >
              Customer Portal
            </Link>
            <Link
              href="/admin"
              className="underline decoration-[#71717A] underline-offset-4 hover:text-white"
            >
              Admin Console
            </Link>
          </div>
        </div>
      </div>

      {/* Main Header & Boutique-Industrial Hero */}
      <header className="border-b border-[#D6D1C7] bg-[#FAF8F5]">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <div className="inline-flex items-center gap-2 border border-[#18181B] bg-[#F5F2EB] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#18181B]">
                <Printer className="h-3.5 w-3.5 text-[#EA580C]" />
                Direct-to-Substrate Manufacturing Engine
              </div>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#18181B] sm:text-4xl lg:text-5xl">
                Precision Industrial Print &amp; Laser Fabrication
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#52525B] sm:text-base">
                Configure exact millimeter dimensions, substrate grades, and
                run quantities across 6 specialized production divisions.
                Single-order transparent pricing—no subscriptions, hidden setup
                retainers, or manual quote delays.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 border border-[#D6D1C7] bg-[#F5F2EB] p-3 font-mono text-xs sm:w-auto">
              <div className="border-r border-[#D6D1C7] pr-3">
                <span className="block text-[10px] uppercase text-[#71717A]">
                  REF AREA
                </span>
                <span className="font-bold text-[#18181B]">
                  {REFERENCE_WIDTH_MM}×{REFERENCE_HEIGHT_MM}mm
                </span>
              </div>
              <div className="border-r border-[#D6D1C7] px-2">
                <span className="block text-[10px] uppercase text-[#71717A]">
                  MAX TIER
                </span>
                <span className="font-bold text-[#EA580C]">25% OFF (250+)</span>
              </div>
              <div className="pl-2">
                <span className="block text-[10px] uppercase text-[#71717A]">
                  BILLING
                </span>
                <span className="font-bold text-[#18181B]">PER-ORDER</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Deliverable 2A: Equal-Weight Navigation Tiles for All 6 Divisions */}
        <section aria-labelledby="divisions-heading" className="mb-10">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[#EA580C]">
                01 // PRODUCTION DIVISIONS
              </span>
              <h2
                id="divisions-heading"
                className="text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl"
              >
                Select Manufacturing Division (6 Active Lines)
              </h2>
            </div>
            <span className="font-mono text-xs text-[#52525B]">
              EQUAL-WEIGHT SPECIFICATION TILES • CLICK TO CONFIGURE
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCT_DIVISIONS.map((division) => {
              const meta = DIVISION_CATALOG_META[division];
              const product =
                products.find((p) => p.division === division) ?? products[0];
              const isSelected = selectedDivision === division;

              return (
                <button
                  key={division}
                  type="button"
                  onClick={() => handleSelectDivision(division)}
                  data-testid={`division-tile-${division}`}
                  className={`group flex h-full flex-col justify-between border p-5 text-left transition-all ${
                    isSelected
                      ? "border-[#18181B] bg-[#18181B] text-[#FAF8F5] shadow-[4px_4px_0px_0px_#EA580C]"
                      : "border-[#D6D1C7] bg-[#FAF8F5] text-[#18181B] hover:border-[#18181B]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${
                          isSelected ? "text-[#FB923C]" : "text-[#EA580C]"
                        }`}
                      >
                        {meta.code}
                      </span>
                      <span
                        className={`border px-2 py-0.5 font-mono text-[11px] ${
                          isSelected
                            ? "border-[#3F3F46] bg-[#27272A] text-[#E4E0D8]"
                            : "border-[#E4E0D8] bg-[#F5F2EB] text-[#52525B]"
                        }`}
                      >
                        From ZAR {Number(product.base_unit_price).toFixed(2)}/u
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-lg font-bold tracking-tight">
                      {meta.title}
                    </h3>
                    <p
                      className={`mt-1.5 text-xs leading-relaxed ${
                        isSelected ? "text-[#D4D4D8]" : "text-[#52525B]"
                      }`}
                    >
                      {meta.tagline}
                    </p>
                  </div>

                  <div
                    className={`mt-4 border-t pt-3 font-mono text-[11px] ${
                      isSelected
                        ? "border-[#3F3F46] text-[#A1A1AA]"
                        : "border-[#E4E0D8] text-[#71717A]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span>{meta.specsBadge}</span>
                      <ChevronRight
                        className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${
                          isSelected ? "text-[#FB923C]" : "text-[#18181B]"
                        }`}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Deliverable 2B: Interactive Product Configurator & Instant Price Calculator */}
        <section
          aria-labelledby="configurator-heading"
          className="mb-14 border border-[#18181B] bg-[#FAF8F5] shadow-[6px_6px_0px_0px_#18181B]"
        >
          <div className="border-b border-[#D6D1C7] bg-[#18181B] px-5 py-4 text-[#FAF8F5] sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-xs uppercase tracking-widest text-[#FB923C]">
                  02 // LIVE PARAMETRIC CONFIGURATOR &amp; INSTANT QUOTE ENGINE
                </span>
                <h2
                  id="configurator-heading"
                  className="mt-0.5 text-xl font-bold text-white sm:text-2xl"
                >
                  {activeProduct.name}
                </h2>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="border border-[#3F3F46] bg-[#27272A] px-2.5 py-1 text-[#E4E0D8]">
                  SLUG: {activeProduct.slug}
                </span>
                <span className="border border-[#EA580C] bg-[#EA580C]/20 px-2.5 py-1 text-[#FDBA74]">
                  {activeProduct.dpi} DPI • {activeProduct.bleed_mm}mm BLEED
                </span>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleCheckoutSubmit}
            className="grid grid-cols-1 lg:grid-cols-12"
          >
            {/* Left 7 Columns: Parametric Dimension, Material, Orientation & Quantity Controls */}
            <div className="space-y-6 border-b border-[#D6D1C7] p-5 sm:p-6 lg:col-span-7 lg:border-b-0 lg:border-r">
              {/* Step 1: Dimensions in Millimeters */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]">
                    <Ruler className="h-4 w-4 text-[#EA580C]" />
                    1. Trim Dimensions (Millimeters)
                  </label>
                  <span className="font-mono text-xs text-[#52525B]">
                    Area: {(widthMm * heightMm).toLocaleString()} mm² (
                    {((widthMm * heightMm) / 10000).toFixed(2)}× ref)
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Width Input */}
                  <div className="border border-[#D6D1C7] bg-[#F5F2EB] p-3.5">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <label htmlFor="input-width-mm" className="font-semibold">
                        WIDTH (mm)
                      </label>
                      <span className="text-[#71717A]">
                        [{activeProduct.min_width_mm}–{activeProduct.max_width_mm}
                        mm]
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        id="input-width-mm"
                        type="number"
                        step={1}
                        value={Number.isNaN(widthMm) ? "" : widthMm}
                        onChange={(e) =>
                          setWidthMm(
                            e.target.value === ""
                              ? Number.NaN
                              : Number(e.target.value)
                          )
                        }
                        className="w-full border border-[#18181B] bg-white px-3 py-2 font-mono text-base font-bold text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#EA580C]"
                      />
                      <span className="font-mono text-xs font-semibold text-[#52525B]">
                        mm
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Width slider"
                      min={activeProduct.min_width_mm}
                      max={activeProduct.max_width_mm}
                      value={
                        Number.isFinite(widthMm)
                          ? Math.min(
                              activeProduct.max_width_mm,
                              Math.max(activeProduct.min_width_mm, widthMm)
                            )
                          : activeProduct.min_width_mm
                      }
                      onChange={(e) => setWidthMm(Number(e.target.value))}
                      className="mt-2 w-full accent-[#EA580C]"
                    />
                  </div>

                  {/* Height Input */}
                  <div className="border border-[#D6D1C7] bg-[#F5F2EB] p-3.5">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <label
                        htmlFor="input-height-mm"
                        className="font-semibold"
                      >
                        HEIGHT (mm)
                      </label>
                      <span className="text-[#71717A]">
                        [{activeProduct.min_height_mm}–
                        {activeProduct.max_height_mm}mm]
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        id="input-height-mm"
                        type="number"
                        step={1}
                        value={Number.isNaN(heightMm) ? "" : heightMm}
                        onChange={(e) =>
                          setHeightMm(
                            e.target.value === ""
                              ? Number.NaN
                              : Number(e.target.value)
                          )
                        }
                        className="w-full border border-[#18181B] bg-white px-3 py-2 font-mono text-base font-bold text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#EA580C]"
                      />
                      <span className="font-mono text-xs font-semibold text-[#52525B]">
                        mm
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Height slider"
                      min={activeProduct.min_height_mm}
                      max={activeProduct.max_height_mm}
                      value={
                        Number.isFinite(heightMm)
                          ? Math.min(
                              activeProduct.max_height_mm,
                              Math.max(activeProduct.min_height_mm, heightMm)
                            )
                          : activeProduct.min_height_mm
                      }
                      onChange={(e) => setHeightMm(Number(e.target.value))}
                      className="mt-2 w-full accent-[#EA580C]"
                    />
                  </div>
                </div>
              </div>

              {/* Step 2: Substrate / Material Selection */}
              <div>
                <label className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]">
                  <Layers className="h-4 w-4 text-[#EA580C]" />
                  2. Industrial Substrate &amp; Finish Grade
                </label>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {activeProduct.materials.map((mat) => {
                    const isSelected = materialKey === mat.id;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => setMaterialKey(mat.id)}
                        className={`flex items-center justify-between border p-3 text-left transition ${
                          isSelected
                            ? "border-[#18181B] bg-[#18181B] text-white"
                            : "border-[#D6D1C7] bg-[#F5F2EB] text-[#18181B] hover:border-[#18181B]"
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold">{mat.name}</div>
                          <div
                            className={`font-mono text-[11px] ${
                              isSelected ? "text-[#A1A1AA]" : "text-[#71717A]"
                            }`}
                          >
                            KEY: {mat.id}
                          </div>
                        </div>
                        <span
                          className={`border px-2 py-0.5 font-mono text-xs font-semibold ${
                            isSelected
                              ? "border-[#EA580C] bg-[#EA580C] text-white"
                              : "border-[#D6D1C7] bg-white text-[#18181B]"
                          }`}
                        >
                          {mat.price_multiplier.toFixed(2)}×
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Orientation & Run Quantity with Volume Tiers */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
                {/* Orientation Selector */}
                <div className="sm:col-span-5">
                  <label className="block font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]">
                    3. Orientation
                  </label>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {activeProduct.orientations.map((orient) => {
                      const active = orientation === orient;
                      return (
                        <button
                          key={orient}
                          type="button"
                          onClick={() => setOrientation(orient)}
                          className={`border px-3 py-2 font-mono text-xs font-bold uppercase transition ${
                            active
                              ? "border-[#18181B] bg-[#18181B] text-white"
                              : "border-[#D6D1C7] bg-[#F5F2EB] text-[#18181B] hover:border-[#18181B]"
                          }`}
                        >
                          {orient}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Quantity Input & Preset Tiers */}
                <div className="sm:col-span-7">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="input-quantity"
                      className="font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]"
                    >
                      4. Production Run Quantity
                    </label>
                    <span className="font-mono text-[11px] text-[#EA580C]">
                      Instant Tier Scaling
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      id="input-quantity"
                      type="number"
                      min={1}
                      step={1}
                      value={Number.isNaN(quantity) ? "" : quantity}
                      onChange={(e) =>
                        setQuantity(
                          e.target.value === ""
                            ? Number.NaN
                            : Number(e.target.value)
                        )
                      }
                      className="w-28 border border-[#18181B] bg-white px-3 py-2 font-mono text-base font-bold text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#EA580C]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_QUANTITIES.map((presetQty) => (
                        <button
                          key={presetQty}
                          type="button"
                          onClick={() => setQuantity(presetQty)}
                          className={`border px-2.5 py-1.5 font-mono text-xs font-semibold transition ${
                            quantity === presetQty
                              ? "border-[#EA580C] bg-[#EA580C] text-white"
                              : "border-[#D6D1C7] bg-[#F5F2EB] text-[#18181B] hover:border-[#18181B]"
                          }`}
                        >
                          {presetQty}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Volume Discount Tier Schedule Table */}
              <div className="border border-[#D6D1C7] bg-[#F5F2EB] p-3.5">
                <div className="mb-2 flex items-center justify-between font-mono text-xs">
                  <span className="flex items-center gap-1.5 font-bold uppercase text-[#18181B]">
                    <Tag className="h-3.5 w-3.5 text-[#EA580C]" />
                    Volume Discount Schedule (Automatic)
                  </span>
                  <span className="text-[#52525B]">
                    Active Tier:{" "}
                    <strong className="text-[#EA580C]">
                      {pricingResult.ok
                        ? `${pricingResult.data.volumeDiscountPct}% OFF`
                        : "—"}
                    </strong>
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 font-mono text-xs">
                  {activeTiers.map((tier) => {
                    const isCurrentTier =
                      Number.isFinite(quantity) &&
                      quantity >= tier.min_qty &&
                      (tier.max_qty === null || quantity <= tier.max_qty);
                    const rangeLabel =
                      tier.max_qty === null
                        ? `${tier.min_qty}+ units`
                        : `${tier.min_qty}–${tier.max_qty} units`;

                    return (
                      <button
                        key={tier.min_qty}
                        type="button"
                        onClick={() => setQuantity(tier.min_qty)}
                        className={`border p-2 text-center transition ${
                          isCurrentTier
                            ? "border-[#EA580C] bg-[#18181B] text-white"
                            : "border-[#D6D1C7] bg-white text-[#18181B] hover:border-[#18181B]"
                        }`}
                      >
                        <div className="text-[11px] opacity-80">
                          {rangeLabel}
                        </div>
                        <div
                          className={`mt-0.5 text-sm font-bold ${
                            isCurrentTier ? "text-[#FB923C]" : "text-[#18181B]"
                          }`}
                        >
                          -{tier.discount_pct}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Variable Numbering & Production Notes */}
              <div className="grid grid-cols-1 gap-4 border-t border-[#D6D1C7] pt-4 sm:grid-cols-2">
                <div>
                  <label className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-[#18181B]">
                    <input
                      type="checkbox"
                      checked={variableDataEnabled}
                      onChange={(e) =>
                        setVariableDataEnabled(e.target.checked)
                      }
                      className="h-4 w-4 accent-[#EA580C]"
                    />
                    Enable Variable CSV Numbering
                  </label>
                  {variableDataEnabled && (
                    <div className="mt-2 flex items-center gap-2 font-mono text-xs">
                      <span>Start #:</span>
                      <input
                        type="number"
                        value={startNumber}
                        onChange={(e) =>
                          setStartNumber(Number(e.target.value) || 1)
                        }
                        className="w-24 border border-[#18181B] bg-white px-2 py-1 font-bold"
                      />
                      <span className="text-[#52525B]">
                        → #{startNumber + Math.max(1, quantity || 1) - 1}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="input-notes"
                    className="block font-mono text-xs font-bold uppercase text-[#18181B]"
                  >
                    Pre-Press / Die-Line Notes
                  </label>
                  <input
                    id="input-notes"
                    type="text"
                    placeholder="e.g., Pantone match, drill hole offset..."
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    className="mt-1.5 w-full border border-[#D6D1C7] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#18181B] focus:outline-none"
                  />
                </div>
              </div>

              {/* Technical Preflight Telemetry Strip */}
              <div className="border border-[#D6D1C7] bg-[#18181B] p-3.5 font-mono text-xs text-[#E4E0D8]">
                <div className="flex items-center justify-between border-b border-[#3F3F46] pb-2 text-[11px] text-[#A1A1AA]">
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <Cpu className="h-3.5 w-3.5 text-[#FB923C]" />
                    PREFLIGHT CANVAS &amp; RASTER TELEMETRY
                  </span>
                  <span>{divisionMeta.machineProcess}</span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <span className="block text-[10px] text-[#A1A1AA]">
                      WITH BLEED ({canvasDimensions.bleedMm}mm)
                    </span>
                    <span className="font-bold text-white">
                      {canvasDimensions.totalWidthMm} ×{" "}
                      {canvasDimensions.totalHeightMm} mm
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[#A1A1AA]">
                      SAFE PRINT ZONE
                    </span>
                    <span className="font-bold text-white">
                      {canvasDimensions.safeWidthMm} ×{" "}
                      {canvasDimensions.safeHeightMm} mm
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[#A1A1AA]">
                      RASTER EXPORT ({canvasDimensions.dpi} DPI)
                    </span>
                    <span className="font-bold text-[#FB923C]">
                      {canvasDimensions.totalWidthPx} ×{" "}
                      {canvasDimensions.totalHeightPx} px
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[#A1A1AA]">
                      TOLERANCE
                    </span>
                    <span className="font-bold text-white">
                      {divisionMeta.toleranceSpec}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 5 Columns: Instant Deterministic Pricing Breakdown & Order Checkout */}
            <div className="flex flex-col justify-between bg-[#F5F2EB] p-5 sm:p-6 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between border-b border-[#D6D1C7] pb-3">
                  <div>
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                      DETERMINISTIC PRICE LEDGER
                    </span>
                    <h3 className="text-lg font-bold text-[#18181B]">
                      Single-Order Specification Quote
                    </h3>
                  </div>
                  <span className="border border-[#18181B] bg-white px-2.5 py-1 font-mono text-xs font-bold">
                    NON-SUBSCRIPTION
                  </span>
                </div>

                {!pricingResult.ok ? (
                  <div
                    role="alert"
                    className="mt-4 border-2 border-red-700 bg-red-50 p-4 text-xs text-red-900"
                  >
                    <div className="flex items-center gap-2 font-mono font-bold uppercase">
                      <AlertTriangle className="h-4 w-4 text-red-700" />
                      Specification Validation Error ({pricingResult.error.field}
                      )
                    </div>
                    <p className="mt-1.5 font-mono">
                      {pricingResult.error.message}
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3 font-mono text-xs">
                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>
                        Base Unit Rate ({REFERENCE_WIDTH_MM}×
                        {REFERENCE_HEIGHT_MM}mm ref)
                      </span>
                      <span className="font-semibold text-[#18181B]">
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.baseUnitPrice.toFixed(4)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>
                        Area Scaling Factor ({pricingResult.data.widthMm}×
                        {pricingResult.data.heightMm}mm)
                      </span>
                      <span className="font-semibold text-[#18181B]">
                        {pricingResult.data.areaMultiplier.toFixed(4)}×
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>
                        Substrate Multiplier ({pricingResult.data.materialName})
                      </span>
                      <span className="font-semibold text-[#18181B]">
                        {pricingResult.data.materialMultiplier.toFixed(2)}×
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#D6D1C7] pt-2 text-[#52525B]">
                      <span>Raw Unit Price (Pre-Discount)</span>
                      <span className="font-semibold text-[#18181B]">
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.rawUnitPrice.toFixed(4)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>
                        Gross Subtotal ({pricingResult.data.quantity} units)
                      </span>
                      <span
                        data-testid="price-subtotal"
                        className="font-semibold text-[#18181B]"
                      >
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.subtotal.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#EA580C]">
                      <span>
                        Volume Tier Discount (
                        {pricingResult.data.volumeDiscountPct}%)
                      </span>
                      <span
                        data-testid="price-discount"
                        className="font-bold"
                      >
                        -{pricingResult.data.currency}{" "}
                        {pricingResult.data.discountAmount.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#D6D1C7] pt-2 text-[#18181B]">
                      <span className="font-bold">
                        Net Unit Price (After Tier Discount)
                      </span>
                      <span
                        data-testid="price-unit"
                        className="bg-[#18181B] px-2 py-0.5 font-bold text-white"
                      >
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.unitPrice.toFixed(4)} / unit
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>Taxable Amount (Excl. VAT)</span>
                      <span
                        data-testid="price-taxable"
                        className="font-semibold text-[#18181B]"
                      >
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.taxableAmount.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[#52525B]">
                      <span>
                        VAT ({(pricingResult.data.taxRateBps / 100).toFixed(1)}%
                        / {pricingResult.data.taxRateBps} bps)
                      </span>
                      <span
                        data-testid="price-tax"
                        className="font-semibold text-[#18181B]"
                      >
                        {pricingResult.data.currency}{" "}
                        {pricingResult.data.taxAmount.toFixed(2)}
                      </span>
                    </div>

                    <div className="mt-4 border-2 border-[#18181B] bg-white p-4">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[#71717A]">
                            GRAND TOTAL (INCL. VAT)
                          </span>
                          <span className="text-[11px] text-[#52525B]">
                            One-time manufacturing order
                          </span>
                        </div>
                        <div
                          data-testid="price-grand-total"
                          className="text-2xl font-extrabold text-[#18181B]"
                        >
                          {pricingResult.data.currency}{" "}
                          {pricingResult.data.grandTotal.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Checkout Action & Server-Authoritative Security Notice */}
              <div className="mt-6 space-y-3">
                {checkoutError && (
                  <div
                    role="alert"
                    className="border border-red-700 bg-red-50 p-3 font-mono text-xs text-red-900"
                  >
                    <strong>Checkout Blocked:</strong> {checkoutError}
                  </div>
                )}

                {orderConfirmation && (
                  <div
                    role="status"
                    className="border-2 border-emerald-800 bg-emerald-50 p-4 font-mono text-xs text-emerald-950"
                  >
                    <div className="flex items-center gap-2 font-bold uppercase text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      Order Created &amp; Preflight Initialized
                    </div>
                    <div className="mt-2 space-y-1 text-[11px]">
                      <div>
                        Order Number:{" "}
                        <strong>{orderConfirmation.orderNumber}</strong> (
                        {orderConfirmation.paymentStatus})
                      </div>
                      <div>
                        Server Total:{" "}
                        <strong>
                          {orderConfirmation.currency}{" "}
                          {orderConfirmation.grandTotal.toFixed(2)}
                        </strong>{" "}
                        (Xero Ref: {orderConfirmation.xeroInvoiceNumber})
                      </div>
                      <div>
                        Proof Version:{" "}
                        <strong>
                          v{orderConfirmation.proofVersionNumber} [
                          {orderConfirmation.proofStatus}]
                        </strong>
                      </div>
                      <div className="flex items-center gap-1 break-all">
                        <Lock className="h-3 w-3 shrink-0 text-amber-700" />
                        <span>
                          Output Vault:{" "}
                          <strong>{orderConfirmation.outputDirName}</strong>{" "}
                          (Locked until proof approval)
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!pricingResult.ok || isSubmitting}
                  className="flex w-full items-center justify-center gap-2 border-2 border-[#18181B] bg-[#EA580C] px-5 py-3.5 font-mono text-sm font-bold uppercase tracking-wider text-white shadow-[4px_4px_0px_0px_#18181B] transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileCheck2 className="h-4 w-4" />
                  {isSubmitting
                    ? "Verifying Specs & Creating Order..."
                    : "Submit Order & Initialize Proof v1 (Sandbox Paid)"}
                </button>

                <div className="flex items-start gap-2 text-[11px] leading-snug text-[#52525B]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#18181B]" />
                  <span>
                    <strong>Server-Authoritative Checkout:</strong> `POST
                    /api/orders` reloads authoritative product constraints from
                    Supabase, recomputes pricing &amp; VAT server-side, generates
                    the Xero `ACCREC` invoice payload, and initializes `PENDING`
                    Proof v1 + locked production output directory.
                  </span>
                </div>
              </div>
            </div>
          </form>
        </section>

        {/* Deliverable 2C: Live Print Gallery Filterable by Division */}
        <section aria-labelledby="gallery-heading" className="mb-12">
          <div className="mb-5 flex flex-col justify-between gap-4 border-b border-[#D6D1C7] pb-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[#EA580C]">
                03 // VERIFIED PRODUCTION ARCHIVE
              </span>
              <h2
                id="gallery-heading"
                className="text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl"
              >
                Live Print &amp; Fabrication Gallery
              </h2>
            </div>

            {/* Division Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 flex items-center gap-1 font-mono text-xs text-[#52525B]">
                <Filter className="h-3.5 w-3.5" /> Filter:
              </span>
              <button
                type="button"
                onClick={() => setGalleryFilter("ALL")}
                className={`border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  galleryFilter === "ALL"
                    ? "border-[#18181B] bg-[#18181B] text-white"
                    : "border-[#D6D1C7] bg-[#FAF8F5] text-[#18181B] hover:border-[#18181B]"
                }`}
              >
                ALL ({PRINT_GALLERY_SAMPLES.length})
              </button>
              {PRODUCT_DIVISIONS.map((div) => {
                const meta = DIVISION_CATALOG_META[div];
                const active = galleryFilter === div;
                return (
                  <button
                    key={div}
                    type="button"
                    onClick={() => setGalleryFilter(div)}
                    className={`border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                      active
                        ? "border-[#EA580C] bg-[#EA580C] text-white"
                        : "border-[#D6D1C7] bg-[#FAF8F5] text-[#18181B] hover:border-[#18181B]"
                    }`}
                  >
                    {meta.shortTitle}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGallery.map((item) => {
              const divMeta = DIVISION_CATALOG_META[item.division];
              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between border border-[#D6D1C7] bg-[#FAF8F5] p-5 transition hover:border-[#18181B]"
                >
                  <div>
                    {/* Schematic Visual Preview Header */}
                    <div className="relative mb-4 flex h-36 flex-col justify-between border border-[#18181B] bg-[#18181B] p-3.5 font-mono text-xs text-white">
                      <div className="flex items-center justify-between">
                        <span
                          className="px-2 py-0.5 text-[10px] font-bold uppercase text-white"
                          style={{ backgroundColor: item.accentHex }}
                        >
                          {item.badgeCode}
                        </span>
                        <span className="text-[11px] text-[#A1A1AA]">
                          {item.dimensionsMm}
                        </span>
                      </div>

                      {/* Technical Registration Crosshairs & Die Line Graphic */}
                      <div className="my-auto flex items-center justify-center border border-dashed border-[#52525B] py-3 text-center">
                        <div>
                          <div className="text-[10px] uppercase tracking-widest text-[#A1A1AA]">
                            {divMeta.shortTitle} SPECIMEN
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-[#F5F2EB]">
                            {item.dpiSpec}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-[#A1A1AA]">
                        <span>RUN: {item.runQuantity} UNITS</span>
                        <span>CLIENT: {item.client}</span>
                      </div>
                    </div>

                    <h3 className="text-base font-bold text-[#18181B]">
                      {item.title}
                    </h3>
                    <p className="mt-1 font-mono text-xs text-[#52525B]">
                      Substrate: {item.materialLabel}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-[#71717A]">
                      Finishing: {item.finishSpec}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-[#E4E0D8] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectDivision(item.division);
                        window.scrollTo({ top: 280, behavior: "smooth" });
                      }}
                      className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#EA580C] hover:underline"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Load Division in Configurator
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
