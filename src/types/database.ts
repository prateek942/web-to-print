export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "customer" | "admin";

export type ProductDivision =
  | "labels_stickers"
  | "race_event_numbers"
  | "mtb_boards"
  | "stamps"
  | "trophies"
  | "laser_cut";

export const PRODUCT_DIVISIONS: readonly ProductDivision[] = [
  "labels_stickers",
  "race_event_numbers",
  "mtb_boards",
  "stamps",
  "trophies",
  "laser_cut",
] as const;

export type OrderStatus =
  | "QUOTE"
  | "ORDER"
  | "ARTWORK"
  | "PROOF"
  | "PRODUCTION"
  | "COMPLETED";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "QUOTE",
  "ORDER",
  "ARTWORK",
  "PROOF",
  "PRODUCTION",
  "COMPLETED",
] as const;

export type ProofStatus = "PENDING" | "APPROVED" | "CHANGES_REQUESTED";

export const PROOF_STATUSES: readonly ProofStatus[] = [
  "PENDING",
  "APPROVED",
  "CHANGES_REQUESTED",
] as const;

export type Orientation = "portrait" | "landscape" | "square";

export interface ProductMaterial {
  id: string;
  key?: string;
  name: string;
  price_multiplier: number;
}

export interface VolumeDiscountTier {
  min_qty: number;
  max_qty: number | null;
  discount_pct: number;
}

export interface PrintableZoneConfig {
  safe_margin_mm: number;
  corner_radius_mm?: number;
  allow_full_bleed?: boolean;
  hole_punch_diameter_mm?: number;
  hole_offset_mm?: number;
  cable_tie_slots?: number;
  die_line_preset?: string;
  monochrome_only?: boolean;
  min_stroke_mm?: number;
  base_slot_height_mm?: number;
  supports_engraving_layer?: boolean;
  kerf_compensation_mm?: number;
  min_bridge_width_mm?: number;
}

export interface DesignConfig {
  width_mm: number;
  height_mm: number;
  material_id: string;
  material_key?: string;
  orientation: Orientation;
  quantity: number;
  customer_notes?: string;
  variable_data?: {
    enabled: boolean;
    start_number?: number;
    end_number?: number;
    csv_columns?: string[];
  };
}

export interface PricingBreakdown {
  currency: string;
  quantity: number;
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  referenceAreaMm2: number;
  materialKey: string;
  materialName: string;
  orientation: Orientation;
  baseUnitPrice: number;
  materialMultiplier: number;
  areaMultiplier: number;
  rawUnitPrice: number;
  volumeDiscountPct: number;
  unitPrice: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxRateBps: number;
  taxAmount: number;
  grandTotal: number;
  // Snake-case aliases for backwards-compatibility with existing DB JSONB queries/tests
  base_unit_price: number;
  material_multiplier: number;
  area_multiplier: number;
  raw_unit_price: number;
  volume_discount_pct: number;
  discounted_unit_price: number;
  discount_amount: number;
  taxable_amount: number;
  tax_rate_bps: number;
  tax_amount: number;
  total: number;
}

export interface XeroLineItem {
  ItemCode: string;
  Description: string;
  Quantity: number;
  UnitAmount: number;
  DiscountRate: number;
  LineAmount: number;
  TaxType: "OUTPUT";
  TaxAmount: number;
  AccountCode: string;
}

export interface XeroInvoicePayload {
  Type: "ACCREC";
  Contact: {
    ContactID: string;
    Name: string;
    EmailAddress: string;
  };
  InvoiceNumber: string;
  Reference: string;
  Date: string;
  DueDate: string;
  CurrencyCode: string;
  Status: "AUTHORISED";
  LineAmountTypes: "Exclusive";
  LineItems: XeroLineItem[];
  SubTotal: number;
  TotalTax: number;
  Total: number;
  Metadata: {
    orderNumber: string;
    productId: string;
    productSlug: string;
    division: ProductDivision;
    widthMm: number;
    heightMm: number;
    materialKey: string;
    orientation: Orientation;
    quantity: number;
    taxRateBps: number;
  };
}

export interface ProductionBatchFile {
  type: "csv" | "zip" | "svg" | "dxf" | "pdf";
  filename: string;
  path: string;
}

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  created_at: string;
  updated_at: string;
};

export type ProductRow = {
  id: string;
  slug: string;
  division: ProductDivision;
  name: string;
  description: string | null;
  base_unit_price: number;
  min_width_mm: number;
  max_width_mm: number;
  min_height_mm: number;
  max_height_mm: number;
  bleed_mm: number;
  dpi: number;
  materials: ProductMaterial[];
  orientations: Orientation[];
  volume_discounts: VolumeDiscountTier[];
  tax_rate_bps: number;
  printable_zone: PrintableZoneConfig;
  created_at: string;
  updated_at: string;
};

export type DesignRow = {
  id: string;
  user_id: string;
  product_id: string;
  title: string;
  config: DesignConfig;
  canvas_json: Record<string, unknown>;
  uploaded_artwork_url: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderRow = {
  id: string;
  order_number: string;
  user_id: string;
  product_id: string;
  design_id: string | null;
  status: OrderStatus;
  config: DesignConfig;
  pricing_breakdown: PricingBreakdown;
  xero_payload: XeroInvoicePayload | Record<string, unknown>;
  payment_status: string;
  created_at: string;
  updated_at: string;
};

export type ProofVersionRow = {
  id: string;
  order_id: string;
  version_number: number;
  preview_url: string;
  status: ProofStatus;
  change_notes: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
};

export type ProductionOutputRow = {
  id: string;
  order_id: string;
  output_dir_name: string;
  pdf_path: string;
  png_path: string;
  csv_zip_or_files: ProductionBatchFile[];
  is_unlocked: boolean;
  generated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: ProductRow;
        Insert: {
          id?: string;
          slug: string;
          division: ProductDivision;
          name: string;
          description?: string | null;
          base_unit_price: number;
          min_width_mm: number;
          max_width_mm: number;
          min_height_mm: number;
          max_height_mm: number;
          bleed_mm?: number;
          dpi?: number;
          materials?: ProductMaterial[];
          orientations?: Orientation[];
          volume_discounts?: VolumeDiscountTier[];
          tax_rate_bps?: number;
          printable_zone?: PrintableZoneConfig;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          division?: ProductDivision;
          name?: string;
          description?: string | null;
          base_unit_price?: number;
          min_width_mm?: number;
          max_width_mm?: number;
          min_height_mm?: number;
          max_height_mm?: number;
          bleed_mm?: number;
          dpi?: number;
          materials?: ProductMaterial[];
          orientations?: Orientation[];
          volume_discounts?: VolumeDiscountTier[];
          tax_rate_bps?: number;
          printable_zone?: PrintableZoneConfig;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      designs: {
        Row: DesignRow;
        Insert: {
          id?: string;
          user_id: string;
          product_id: string;
          title: string;
          config?: DesignConfig;
          canvas_json?: Record<string, unknown>;
          uploaded_artwork_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          product_id?: string;
          title?: string;
          config?: DesignConfig;
          canvas_json?: Record<string, unknown>;
          uploaded_artwork_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: OrderRow;
        Insert: {
          id?: string;
          order_number: string;
          user_id: string;
          product_id: string;
          design_id?: string | null;
          status?: OrderStatus;
          config?: DesignConfig;
          pricing_breakdown?: PricingBreakdown;
          xero_payload?: XeroInvoicePayload | Record<string, unknown>;
          payment_status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_number?: string;
          user_id?: string;
          product_id?: string;
          design_id?: string | null;
          status?: OrderStatus;
          config?: DesignConfig;
          pricing_breakdown?: PricingBreakdown;
          xero_payload?: XeroInvoicePayload | Record<string, unknown>;
          payment_status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      proof_versions: {
        Row: ProofVersionRow;
        Insert: {
          id?: string;
          order_id: string;
          version_number: number;
          preview_url: string;
          status?: ProofStatus;
          change_notes?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          version_number?: number;
          preview_url?: string;
          status?: ProofStatus;
          change_notes?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      production_outputs: {
        Row: ProductionOutputRow;
        Insert: {
          id?: string;
          order_id: string;
          output_dir_name: string;
          pdf_path: string;
          png_path: string;
          csv_zip_or_files?: ProductionBatchFile[];
          is_unlocked?: boolean;
          generated_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          output_dir_name?: string;
          pdf_path?: string;
          png_path?: string;
          csv_zip_or_files?: ProductionBatchFile[];
          is_unlocked?: boolean;
          generated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
    };
    Enums: {
      user_role: UserRole;
      product_division: ProductDivision;
      order_status: OrderStatus;
      proof_status: ProofStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
