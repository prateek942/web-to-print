import type { ProductDivision, ProductRow } from "@/types";

export interface PrintGallerySample {
  id: string;
  division: ProductDivision;
  title: string;
  client: string;
  dimensionsMm: string;
  materialLabel: string;
  finishSpec: string;
  runQuantity: number;
  dpiSpec: string;
  accentHex: string;
  badgeCode: string;
}

export interface DivisionCatalogMeta {
  division: ProductDivision;
  code: string;
  title: string;
  shortTitle: string;
  tagline: string;
  specsBadge: string;
  machineProcess: string;
  toleranceSpec: string;
  defaultWidthMm: number;
  defaultHeightMm: number;
}

export const DIVISION_CATALOG_META: Record<
  ProductDivision,
  DivisionCatalogMeta
> = {
  labels_stickers: {
    division: "labels_stickers",
    code: "DIV-01 // LBL",
    title: "Labels & Die-Cut Stickers",
    shortTitle: "Labels & Stickers",
    tagline:
      "Contour kiss-cut and die-cut outdoor vinyl stickers with UV overlaminate.",
    specsBadge: "20–300mm • 300 DPI • 3.0mm Bleed",
    machineProcess: "Roland TrueVIS Eco-Solvent + Optical Contour Plotter",
    toleranceSpec: "±0.25mm kiss/through-cut registration",
    defaultWidthMm: 100,
    defaultHeightMm: 100,
  },
  race_event_numbers: {
    division: "race_event_numbers",
    code: "DIV-02 // BIB",
    title: "Race & Event Numbers",
    shortTitle: "Race Bibs",
    tagline:
      "Waterproof DuPont Tyvek marathon & trail bibs with variable CSV runner serialization.",
    specsBadge: "150–240mm • 300 DPI • 4x Corner Eyelets",
    machineProcess: "High-Speed UV Inkjet + Automated 4.5mm Eyelet Punch",
    toleranceSpec: "Tear-proof 55–75gsm Tyvek substrate",
    defaultWidthMm: 210,
    defaultHeightMm: 150,
  },
  mtb_boards: {
    division: "mtb_boards",
    code: "DIV-03 // MTB",
    title: "MTB Handlebar Number Boards",
    shortTitle: "MTB Boards",
    tagline:
      "High-flex polypropylene enduro and downhill plates with mud-shedding gloss shield.",
    specsBadge: "160–220mm • 500–800µm Flex PP",
    machineProcess: "Flatbed UV Cure + CNC Drag-Knife Zip-Tie Slot Die",
    toleranceSpec: "4x reinforced cable-tie slots, cold-crack resistant",
    defaultWidthMm: 200,
    defaultHeightMm: 160,
  },
  stamps: {
    division: "stamps",
    code: "DIV-04 // STP",
    title: "Self-Inking Rubber Stamps",
    shortTitle: "Stamps",
    tagline:
      "Commercial self-inking mechanisms with high-definition CO2 laser-engraved rubber dies.",
    specsBadge: "15–75mm • 600 DPI • 1.2mm Engraving Depth",
    machineProcess: "Trotec Speedy 600 DPI Laser Rubber Relief Engraving",
    toleranceSpec: "0.25mm minimum stroke width, monochrome relief",
    defaultWidthMm: 50,
    defaultHeightMm: 30,
  },
  trophies: {
    division: "trophies",
    code: "DIV-05 // TRP",
    title: "Bespoke Cast Acrylic Trophies",
    shortTitle: "Trophies",
    tagline:
      "Freestanding 10–12mm optical cast acrylic awards combining subsurface laser & UV layers.",
    specsBadge: "80–250mm • 10–12mm Cast Acrylic",
    machineProcess: "Diamond-Polished Flame Edge + Multi-Layer UV + White Ink",
    toleranceSpec: "±0.15mm interlocking friction base slot",
    defaultWidthMm: 120,
    defaultHeightMm: 220,
  },
  laser_cut: {
    division: "laser_cut",
    code: "DIV-06 // LSR",
    title: "Precision Laser-Cut Signage",
    shortTitle: "Laser Cut",
    tagline:
      "Vector-contour CO2 laser-cut architectural acrylic and Baltic birch panels.",
    specsBadge: "50–600mm • 0.15mm Kerf Compensated",
    machineProcess: "150W CO2 Gantry Laser + Vector Path Kerf Compensation",
    toleranceSpec: "2.0mm min bridge width, burr-free optical edge",
    defaultWidthMm: 300,
    defaultHeightMm: 200,
  },
};

/**
 * Fallback catalog matching `supabase/seed.sql` so the storefront configurator renders
 * immediately even before a live Supabase database connection is configured, while seamlessly
 * hydrating from live `public.products` rows when available.
 */
export const SEEDED_PRODUCTS_FALLBACK: readonly ProductRow[] = [
  {
    id: "10000000-0000-0000-0000-000000000001",
    slug: "die-cut-vinyl-stickers",
    division: "labels_stickers",
    name: "Die-Cut Weatherproof Vinyl Stickers",
    description:
      "Custom contour-cut outdoor-grade vinyl stickers with UV laminate protection.",
    base_unit_price: 1.25,
    min_width_mm: 20,
    max_width_mm: 300,
    min_height_mm: 20,
    max_height_mm: 300,
    bleed_mm: 3.0,
    dpi: 300,
    materials: [
      { id: "gloss_vinyl", name: "Gloss White Vinyl", price_multiplier: 1.0 },
      { id: "matte_vinyl", name: "Matte White Vinyl", price_multiplier: 1.05 },
      {
        id: "holographic_vinyl",
        name: "Holographic Vinyl",
        price_multiplier: 1.35,
      },
      {
        id: "clear_poly",
        name: "Clear Polypropylene",
        price_multiplier: 1.15,
      },
    ],
    orientations: ["portrait", "landscape", "square"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 2.5,
      corner_radius_mm: 2.0,
      allow_full_bleed: true,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
  {
    id: "10000000-0000-0000-0000-000000000002",
    slug: "tyvek-marathon-race-bib",
    division: "race_event_numbers",
    name: "Tyvek Marathon & Trail Race Bibs",
    description:
      "Tear-resistant, waterproof DuPont Tyvek race numbers with 4 corner eyelets and variable runner numbering.",
    base_unit_price: 0.95,
    min_width_mm: 150,
    max_width_mm: 240,
    min_height_mm: 120,
    max_height_mm: 200,
    bleed_mm: 3.0,
    dpi: 300,
    materials: [
      { id: "tyvek_55gsm", name: "DuPont Tyvek 55gsm", price_multiplier: 1.0 },
      {
        id: "tyvek_75gsm_pro",
        name: "DuPont Tyvek 75gsm Heavy Duty",
        price_multiplier: 1.2,
      },
    ],
    orientations: ["landscape", "portrait"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 8.0,
      hole_punch_diameter_mm: 4.5,
      hole_offset_mm: 10.0,
      allow_full_bleed: true,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
  {
    id: "10000000-0000-0000-0000-000000000003",
    slug: "enduro-mtb-number-board",
    division: "mtb_boards",
    name: "Enduro & Downhill MTB Handlebar Number Board",
    description:
      "High-flex polypropylene handlebar race plate with zip-tie slots and mud-resistant gloss laminate.",
    base_unit_price: 4.5,
    min_width_mm: 160,
    max_width_mm: 220,
    min_height_mm: 140,
    max_height_mm: 200,
    bleed_mm: 3.0,
    dpi: 300,
    materials: [
      {
        id: "flex_pp_500mic",
        name: "500 Micron Flex Polypropylene",
        price_multiplier: 1.0,
      },
      {
        id: "flex_pp_800mic",
        name: "800 Micron Pro Enduro Shield",
        price_multiplier: 1.3,
      },
    ],
    orientations: ["landscape"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 10.0,
      cable_tie_slots: 4,
      die_line_preset: "enduro_standard_v2",
      allow_full_bleed: true,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
  {
    id: "10000000-0000-0000-0000-000000000004",
    slug: "self-inking-rubber-stamp",
    division: "stamps",
    name: "Precision Laser-Engraved Self-Inking Stamp",
    description:
      "Commercial-grade self-inking stamp housing with high-definition laser-engraved natural rubber die.",
    base_unit_price: 24.0,
    min_width_mm: 15,
    max_width_mm: 75,
    min_height_mm: 15,
    max_height_mm: 45,
    bleed_mm: 0.0,
    dpi: 600,
    materials: [
      {
        id: "trodat_black",
        name: "Self-Inking Housing (Black Ink)",
        price_multiplier: 1.0,
      },
      {
        id: "trodat_blue",
        name: "Self-Inking Housing (Blue Ink)",
        price_multiplier: 1.0,
      },
      {
        id: "trodat_red",
        name: "Self-Inking Housing (Red Ink)",
        price_multiplier: 1.05,
      },
    ],
    orientations: ["landscape", "square"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 1.5,
      monochrome_only: true,
      min_stroke_mm: 0.25,
      allow_full_bleed: false,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
  {
    id: "10000000-0000-0000-0000-000000000005",
    slug: "laser-engraved-acrylic-trophy",
    division: "trophies",
    name: "Custom Cast Acrylic Award Trophy with UV Print",
    description:
      "Freestanding 10mm optical-grade cast acrylic trophy with rotary laser engraving and full-color UV print accents.",
    base_unit_price: 38.5,
    min_width_mm: 80,
    max_width_mm: 250,
    min_height_mm: 120,
    max_height_mm: 350,
    bleed_mm: 2.0,
    dpi: 300,
    materials: [
      {
        id: "clear_acrylic_10mm",
        name: "10mm Optical Clear Cast Acrylic",
        price_multiplier: 1.0,
      },
      {
        id: "frosted_acrylic_10mm",
        name: "10mm Frosted Ice Cast Acrylic",
        price_multiplier: 1.15,
      },
      {
        id: "black_gold_acrylic_12mm",
        name: "12mm Obsidian Black + Gold Laminate",
        price_multiplier: 1.35,
      },
    ],
    orientations: ["portrait"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 6.0,
      base_slot_height_mm: 15.0,
      supports_engraving_layer: true,
      allow_full_bleed: false,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
  {
    id: "10000000-0000-0000-0000-000000000006",
    slug: "custom-laser-cut-acrylic-sign",
    division: "laser_cut",
    name: "Precision CO2 Laser-Cut Architectural & Event Signage",
    description:
      "Custom vector contour laser-cut acrylic and birch plywood panels with optional standoff mounting holes.",
    base_unit_price: 19.75,
    min_width_mm: 50,
    max_width_mm: 600,
    min_height_mm: 50,
    max_height_mm: 600,
    bleed_mm: 2.0,
    dpi: 300,
    materials: [
      { id: "cast_acrylic_3mm", name: "3mm Cast Acrylic", price_multiplier: 1.0 },
      { id: "cast_acrylic_6mm", name: "6mm Cast Acrylic", price_multiplier: 1.45 },
      {
        id: "baltic_birch_4mm",
        name: "4mm Laser-Grade Baltic Birch Plywood",
        price_multiplier: 1.1,
      },
    ],
    orientations: ["landscape", "portrait", "square"],
    volume_discounts: [
      { min_qty: 1, max_qty: 49, discount_pct: 0 },
      { min_qty: 50, max_qty: 99, discount_pct: 10 },
      { min_qty: 100, max_qty: 249, discount_pct: 18 },
      { min_qty: 250, max_qty: null, discount_pct: 25 },
    ],
    tax_rate_bps: 1500,
    printable_zone: {
      safe_margin_mm: 5.0,
      kerf_compensation_mm: 0.15,
      min_bridge_width_mm: 2.0,
      allow_full_bleed: false,
    },
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  },
];

export const PRINT_GALLERY_SAMPLES: readonly PrintGallerySample[] = [
  {
    id: "gal-01",
    division: "labels_stickers",
    title: "Cold-Brew Roastery Metallic Batch Seals",
    client: "Observatory Coffee Works",
    dimensionsMm: "85 × 55 mm",
    materialLabel: "Holographic Vinyl + Matte UV Shield",
    finishSpec: "Contour Die-Cut • 2.0mm Corner Radius",
    runQuantity: 500,
    dpiSpec: "300 DPI CMYK",
    accentHex: "#d97706",
    badgeCode: "JOB-8412 // LBL",
  },
  {
    id: "gal-02",
    division: "race_event_numbers",
    title: "Table Mountain Ultra 100km Runner Bibs",
    client: "Atlantic Trail Series",
    dimensionsMm: "210 × 150 mm",
    materialLabel: "DuPont Tyvek 75gsm Heavy Duty",
    finishSpec: "Variable CSV #1001–#2500 • 4x 4.5mm Eyelets",
    runQuantity: 1500,
    dpiSpec: "300 DPI Weatherproof UV",
    accentHex: "#ea580c",
    badgeCode: "JOB-8439 // BIB",
  },
  {
    id: "gal-03",
    division: "mtb_boards",
    title: "Jonkershoek Enduro Stage Plates",
    client: "Western Cape Gravity Cup",
    dimensionsMm: "200 × 160 mm",
    materialLabel: "800µm Pro Enduro Flex Polypropylene",
    finishSpec: "CNC Drag-Knife Contour • 4x Cable-Tie Slots",
    runQuantity: 350,
    dpiSpec: "300 DPI High-Build Gloss",
    accentHex: "#0284c7",
    badgeCode: "JOB-8451 // MTB",
  },
  {
    id: "gal-04",
    division: "stamps",
    title: "QA Inspection & Batch Approval Stamp",
    client: "Paarden Eiland Precision Engineering",
    dimensionsMm: "58 × 22 mm",
    materialLabel: "Self-Inking Housing (Black Archival Ink)",
    finishSpec: "CO2 Laser Relief • 0.25mm Fine Line",
    runQuantity: 25,
    dpiSpec: "600 DPI Monochrome Vector",
    accentHex: "#4f46e5",
    badgeCode: "JOB-8460 // STP",
  },
  {
    id: "gal-05",
    division: "trophies",
    title: " Cape Tech Exporter of the Year Monolith",
    client: "Maritime Innovation Council",
    dimensionsMm: "140 × 240 mm",
    materialLabel: "12mm Obsidian Black + Gold Cast Acrylic",
    finishSpec: "Rotary Subsurface Laser + Spot White UV",
    runQuantity: 60,
    dpiSpec: "300 DPI Multi-Layer UV",
    accentHex: "#b45309",
    badgeCode: "JOB-8477 // TRP",
  },
  {
    id: "gal-06",
    division: "laser_cut",
    title: "Wayfinding Architectural Standoff Stencils",
    client: "Woodstock Foundry Studios",
    dimensionsMm: "450 × 300 mm",
    materialLabel: "6mm Cast Acrylic + 0.15mm Kerf Offset",
    finishSpec: "150W CO2 Vector Cut • 4x M8 Standoff Bores",
    runQuantity: 120,
    dpiSpec: "Vector DXF + 300 DPI Overlay",
    accentHex: "#059669",
    badgeCode: "JOB-8492 // LSR",
  },
];
