import {
  AuthError,
  getSessionUser,
  requireRole,
} from "@/lib/supabase/auth";
import {
  createSupabaseServerClient,
  createSupabaseServiceRoleClient,
} from "@/lib/supabase/server";
import {
  calculatePricing,
  PricingValidationError,
} from "@/lib/pricing";
import {
  buildProductionOutputManifest,
  clampAllElementsToPrintableZone,
  generateProofSvgDataUrl,
  resolvePrintableZoneBounds,
  type DesignerCanvasElement,
} from "@/lib/print-engine";
import {
  dispatchNotification,
  getInAppNotificationsForUser,
  type NotificationRecord,
} from "@/lib/notifications";
import {
  createOrderProofVersion,
  ProofWorkflowError,
} from "@/lib/proofs/service";
import {
  computeAdminAnalyticsSummary,
  filterAdminProductionJobs,
  type AdminAnalyticsSummary,
  type AdminJobFilterParams,
  type AdminProductionJobItem,
  type CustomerDashboardDataset,
  type CustomerOrderViewItem,
  type DivisionAnalyticsBreakdown,
} from "./analytics";
import {
  ORDER_STATUSES,
  type Database,
  type DesignConfig,
  type DesignRow,
  type OrderRow,
  type OrderStatus,
  type Orientation,
  type PricingBreakdown,
  type ProductionOutputRow,
  type ProductRow,
  type ProfileRow,
  type ProofVersionRow,
  type SessionUser,
  type XeroInvoicePayload,
} from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export {
  computeAdminAnalyticsSummary,
  filterAdminProductionJobs,
  type AdminAnalyticsSummary,
  type AdminJobFilterParams,
  type AdminProductionJobItem,
  type CustomerDashboardDataset,
  type CustomerOrderViewItem,
  type DivisionAnalyticsBreakdown,
};

export interface OrderServiceDependencies {
  supabase?: SupabaseClient<Database>;
  adminSupabase?: SupabaseClient<Database>;
  sessionUser?: SessionUser | null;
  now?: Date;
}

export function buildXeroOrderPayload(params: {
  orderNumber: string;
  user: SessionUser;
  product: ProductRow;
  pricing: PricingBreakdown;
  issuedAt?: Date;
}): XeroInvoicePayload {
  const issuedAt = params.issuedAt ?? new Date();
  const dateStr = issuedAt.toISOString().slice(0, 10);
  const dueDate = new Date(issuedAt.getTime() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return {
    Type: "ACCREC",
    Contact: {
      ContactID: params.user.id,
      Name: params.user.fullName || params.user.email,
      EmailAddress: params.user.email,
    },
    InvoiceNumber: params.orderNumber,
    Reference: `${params.product.division.toUpperCase()} // ${params.product.slug}`,
    Date: dateStr,
    DueDate: dueDate,
    CurrencyCode: params.pricing.currency,
    Status: "AUTHORISED",
    LineAmountTypes: "Exclusive",
    LineItems: [
      {
        ItemCode: params.product.slug,
        Description: `${params.product.name} (${params.pricing.widthMm}x${params.pricing.heightMm}mm, ${params.pricing.materialName}, ${params.pricing.orientation})`,
        Quantity: params.pricing.quantity,
        UnitAmount: params.pricing.rawUnitPrice,
        DiscountRate: params.pricing.volumeDiscountPct,
        LineAmount: params.pricing.taxableAmount,
        TaxType: "OUTPUT",
        TaxAmount: params.pricing.taxAmount,
        AccountCode: "200",
      },
    ],
    SubTotal: params.pricing.taxableAmount,
    TotalTax: params.pricing.taxAmount,
    Total: params.pricing.grandTotal,
    Metadata: {
      orderNumber: params.orderNumber,
      productId: params.product.id,
      productSlug: params.product.slug,
      division: params.product.division,
      widthMm: params.pricing.widthMm,
      heightMm: params.pricing.heightMm,
      materialKey: params.pricing.materialKey,
      orientation: params.pricing.orientation,
      quantity: params.pricing.quantity,
      taxRateBps: params.pricing.taxRateBps,
    },
  };
}

/**
 * Core server-authoritative order creation workflow.
 */
export async function processServerAuthoritativeOrderCheckout(
  rawBody: unknown,
  deps?: OrderServiceDependencies
) {
  const user =
    deps && "sessionUser" in deps
      ? deps.sessionUser
      : await getSessionUser(
          deps?.supabase ? { supabase: deps.supabase } : undefined
        );

  if (!user) {
    throw new AuthError(
      "Authentication required to place an order.",
      401,
      "UNAUTHENTICATED"
    );
  }

  if (!rawBody || typeof rawBody !== "object") {
    throw new PricingValidationError(
      "product",
      "Request payload must be a valid JSON object."
    );
  }

  const body = rawBody as Record<string, unknown>;
  const productId =
    typeof body.productId === "string" && body.productId.trim() !== ""
      ? body.productId.trim()
      : undefined;
  const productSlug =
    typeof body.productSlug === "string" && body.productSlug.trim() !== ""
      ? body.productSlug.trim()
      : undefined;

  if (!productId && !productSlug) {
    throw new PricingValidationError(
      "product",
      "Either 'productId' or 'productSlug' is required."
    );
  }

  const widthMm = Number(body.widthMm);
  const heightMm = Number(body.heightMm);
  const quantity = Number(body.quantity);
  const materialKey =
    typeof body.materialKey === "string" ? body.materialKey.trim() : "";
  const orientation =
    typeof body.orientation === "string"
      ? (body.orientation.trim() as Orientation)
      : ("" as Orientation);

  const supabase = deps?.supabase ?? (await createSupabaseServerClient());

  const productQuery = supabase.from("products").select("*");
  const { data: product, error: productError } = productId
    ? await productQuery.eq("id", productId).maybeSingle<ProductRow>()
    : await productQuery.eq("slug", productSlug!).maybeSingle<ProductRow>();

  if (productError) {
    throw new Error(
      `Failed to load product from database: ${productError.message}`
    );
  }

  if (!product) {
    throw new PricingValidationError(
      "product",
      `Product '${productId ?? productSlug}' was not found.`
    );
  }

  const serverPricing = calculatePricing({
    product,
    widthMm,
    heightMm,
    materialKey,
    orientation,
    quantity,
    currency: "ZAR",
  });

  const now = deps?.now ?? new Date();
  const isoDateStamp = now.toISOString().slice(0, 10);
  const compactDatePart = isoDateStamp.replace(/-/g, "");
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const orderNumber = `WTP-${compactDatePart}-${randomSuffix}`;

  const config: DesignConfig = {
    width_mm: serverPricing.widthMm,
    height_mm: serverPricing.heightMm,
    material_id: serverPricing.materialKey,
    material_key: serverPricing.materialKey,
    orientation: serverPricing.orientation,
    quantity: serverPricing.quantity,
    customer_notes:
      typeof body.customerNotes === "string" && body.customerNotes.trim() !== ""
        ? body.customerNotes.trim()
        : undefined,
    variable_data:
      body.variableData &&
      typeof body.variableData === "object" &&
      (body.variableData as { enabled?: boolean }).enabled
        ? {
            enabled: true,
            start_number: Number(
              (body.variableData as { start_number?: number }).start_number ??
                1001
            ),
            end_number: Number(
              (body.variableData as { end_number?: number }).end_number ??
                1000 + serverPricing.quantity
            ),
          }
        : undefined,
  };

  const xeroPayload = buildXeroOrderPayload({
    orderNumber,
    user,
    product,
    pricing: serverPricing,
    issuedAt: now,
  });

  const { data: createdOrder, error: orderError } = await supabase
    .from("orders")
    .insert({
      order_number: orderNumber,
      user_id: user.id,
      product_id: product.id,
      design_id:
        typeof body.designId === "string" && body.designId.trim() !== ""
          ? body.designId.trim()
          : null,
      status: "ORDER",
      config,
      pricing_breakdown: serverPricing,
      xero_payload: xeroPayload,
      payment_status: "PAID_TEST",
    })
    .select("*")
    .single();

  if (orderError || !createdOrder) {
    throw new Error(
      `Failed to create order record: ${orderError?.message ?? "Unknown error"}`
    );
  }

  let privilegedClient: SupabaseClient<Database> = supabase;
  if (deps?.adminSupabase) {
    privilegedClient = deps.adminSupabase;
  } else if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    privilegedClient = createSupabaseServiceRoleClient();
  }

  const productionManifest = buildProductionOutputManifest({
    orderNumber: createdOrder.order_number,
    division: product.division,
    product,
    config,
    dateStamp: isoDateStamp,
    includeOutputSuffix: true,
  });

  const { data: initialProof, error: proofError } = await privilegedClient
    .from("proof_versions")
    .insert({
      order_id: createdOrder.id,
      version_number: 1,
      preview_url: productionManifest.pngPath,
      status: "PENDING",
      change_notes:
        "Automated preflight proof v1 initialized at checkout awaiting press verification.",
    })
    .select("*")
    .single();

  if (proofError) {
    throw new Error(`Failed to initialize proof version: ${proofError.message}`);
  }

  const { data: productionOutput, error: outputError } = await privilegedClient
    .from("production_outputs")
    .insert({
      order_id: createdOrder.id,
      output_dir_name: productionManifest.outputDirName,
      pdf_path: productionManifest.pdfPath,
      png_path: productionManifest.pngPath,
      csv_zip_or_files: productionManifest.csvZipOrFiles,
      is_unlocked: false,
    })
    .select("*")
    .single();

  if (outputError) {
    throw new Error(
      `Failed to initialize production output manifest: ${outputError.message}`
    );
  }

  const notification = await dispatchNotification({
    eventType: "ORDER_CREATED",
    recipientUserId: user.id,
    recipientEmail: user.email,
    orderId: createdOrder.id,
    orderNumber: createdOrder.order_number,
    metadata: {
      status: createdOrder.status,
      proofVersionNumber: 1,
      proofStatus: "PENDING",
      division: product.division,
      grandTotal: serverPricing.grandTotal,
      currency: serverPricing.currency,
    },
    now,
  });

  return {
    order: createdOrder,
    proofVersion: initialProof,
    productionOutput,
    pricingBreakdown: serverPricing,
    xeroPayload,
    notification,
  };
}

export async function processSaveDesign(
  rawBody: unknown,
  deps?: OrderServiceDependencies
) {
  const supabase = deps?.supabase ?? (await createSupabaseServerClient());
  const user =
    deps && "sessionUser" in deps
      ? deps.sessionUser
      : await getSessionUser({ supabase });

  if (!user) {
    throw new AuthError(
      "Authentication required to save a design.",
      401,
      "UNAUTHENTICATED"
    );
  }

  if (!rawBody || typeof rawBody !== "object") {
    throw new Error("Request body must be a valid JSON object.");
  }

  const body = rawBody as Record<string, unknown>;
  const productId =
    typeof body.productId === "string" && body.productId.trim() !== ""
      ? body.productId.trim()
      : undefined;
  const productSlug =
    typeof body.productSlug === "string" && body.productSlug.trim() !== ""
      ? body.productSlug.trim()
      : undefined;

  if (!productId && !productSlug) {
    throw new Error("Either 'productId' or 'productSlug' is required.");
  }

  const productQuery = supabase.from("products").select("*");
  const { data: product, error: productError } = productId
    ? await productQuery.eq("id", productId).maybeSingle<ProductRow>()
    : await productQuery.eq("slug", productSlug!).maybeSingle<ProductRow>();

  if (productError || !product) {
    throw new Error(
      `Product '${productId ?? productSlug}' could not be loaded.`
    );
  }

  const rawConfig = (body.config ?? {}) as Partial<DesignConfig>;
  const widthMm = Math.min(
    product.max_width_mm,
    Math.max(
      product.min_width_mm,
      Number(rawConfig.width_mm) || product.min_width_mm
    )
  );
  const heightMm = Math.min(
    product.max_height_mm,
    Math.max(
      product.min_height_mm,
      Number(rawConfig.height_mm) || product.min_height_mm
    )
  );

  const config: DesignConfig = {
    width_mm: widthMm,
    height_mm: heightMm,
    material_id:
      typeof rawConfig.material_id === "string" && rawConfig.material_id
        ? rawConfig.material_id
        : (product.materials[0]?.id ?? "standard"),
    orientation:
      (rawConfig.orientation as Orientation) ??
      product.orientations[0] ??
      "landscape",
    quantity: Math.max(1, Math.round(Number(rawConfig.quantity) || 100)),
  };

  const bounds = resolvePrintableZoneBounds(product, config);
  const rawElements = Array.isArray(body.elements)
    ? (body.elements as DesignerCanvasElement[])
    : [];
  const { elements: clampedElements, anyClamped } =
    clampAllElementsToPrintableZone(rawElements, bounds);

  const title =
    typeof body.title === "string" && body.title.trim() !== ""
      ? body.title.trim()
      : `${product.name} Design`;

  const previewDataUrl = generateProofSvgDataUrl({
    bounds,
    elements: clampedElements,
    title,
  });

  const canvasJson: Record<string, unknown> = {
    version: "3.0.0",
    bounds,
    anyClamped,
    elements: clampedElements,
    previewDataUrl,
  };

  const uploadedArtworkUrl =
    typeof body.uploadedArtworkUrl === "string" &&
    body.uploadedArtworkUrl.trim() !== ""
      ? body.uploadedArtworkUrl.trim()
      : clampedElements.find((el) => el.kind === "artwork" && el.artworkUrl)
          ?.artworkUrl ?? null;

  const { data: savedDesign, error: saveError } = await supabase
    .from("designs")
    .insert({
      user_id: user.id,
      product_id: product.id,
      title,
      config,
      canvas_json: canvasJson,
      uploaded_artwork_url: uploadedArtworkUrl,
    })
    .select("*")
    .single();

  if (saveError || !savedDesign) {
    throw new Error(
      `Failed to save design record: ${saveError?.message ?? "Unknown error"}`
    );
  }

  let stagedProof = null;
  if (
    typeof body.orderId === "string" &&
    body.orderId.trim() !== "" &&
    body.attachProofToOrder !== false
  ) {
    const proofResult = await createOrderProofVersion(
      {
        orderId: body.orderId.trim(),
        previewUrl: previewDataUrl,
        changeNotes:
          typeof body.changeNotes === "string"
            ? body.changeNotes
            : "Design saved from Web-to-Print studio and staged as proof snapshot.",
        designId: (savedDesign as DesignRow).id,
      },
      {
        supabase,
        adminSupabase: deps?.adminSupabase,
        sessionUser: user,
      }
    );
    stagedProof = proofResult.proofVersion;
  }

  return {
    design: savedDesign as DesignRow,
    bounds,
    clampedElements,
    anyClamped,
    previewDataUrl,
    stagedProof,
  };
}

function resolveServiceContext(deps?: OrderServiceDependencies) {
  return async () => {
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

    return { supabase, privilegedClient, user };
  };
}

// =============================================================================
// 1. ONE-CLICK REORDER (`reorderExistingOrder`)
// =============================================================================

export interface ReorderInput {
  sourceOrderId: string;
  quantityOverride?: number;
  customerNotesOverride?: string;
}

/**
 * Clones an existing order's configuration and linked design into a brand-new order:
 * - Strictly verifies the caller is authenticated (`401`) and owns the source order (or is admin) (`403`).
 * - Fetches the authoritative product from Supabase and recomputes pricing server-side.
 * - Creates a new `orders` row (`status: 'ORDER'`, `payment_status: 'PAID_TEST'`),
 *   initializes a fresh `proof_versions` row (`version_number: 1`, `status: 'PENDING'`),
 *   initializes a locked `production_outputs` row (`is_unlocked: false`), and dispatches an
 *   `ORDER_REORDERED` notification.
 */
export async function reorderExistingOrder(
  input: ReorderInput,
  deps?: OrderServiceDependencies
) {
  const { supabase, privilegedClient, user } =
    await resolveServiceContext(deps)();

  if (!user) {
    throw new AuthError(
      "Authentication required to reorder.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const { data: sourceOrder, error: sourceError } = await supabase
    .from("orders")
    .select("*")
    .eq("id", input.sourceOrderId)
    .maybeSingle<OrderRow>();

  if (sourceError) {
    throw new Error(`Failed to fetch source order: ${sourceError.message}`);
  }

  if (!sourceOrder) {
    throw new ProofWorkflowError(
      `Source order '${input.sourceOrderId}' was not found.`,
      404,
      "NOT_FOUND"
    );
  }

  // Strict role & ownership isolation: customers can never reorder another customer's order
  if (user.role !== "admin" && sourceOrder.user_id !== user.id) {
    throw new AuthError(
      "Forbidden: you cannot reorder another customer's order.",
      403,
      "FORBIDDEN"
    );
  }

  const { data: product, error: productError } = await supabase
    .from("products")
    .select("*")
    .eq("id", sourceOrder.product_id)
    .maybeSingle<ProductRow>();

  if (productError || !product) {
    throw new ProofWorkflowError(
      `Product '${sourceOrder.product_id}' for source order was not found.`,
      404,
      "NOT_FOUND"
    );
  }

  const srcConfig = sourceOrder.config;
  const quantity =
    typeof input.quantityOverride === "number" &&
    Number.isInteger(input.quantityOverride) &&
    input.quantityOverride >= 1
      ? input.quantityOverride
      : srcConfig.quantity;

  const materialKey =
    srcConfig.material_key ??
    srcConfig.material_id ??
    (product.materials[0]?.id ?? "");

  // Server-authoritative pricing recomputation
  const serverPricing = calculatePricing({
    product,
    widthMm: srcConfig.width_mm,
    heightMm: srcConfig.height_mm,
    materialKey,
    orientation: srcConfig.orientation,
    quantity,
    currency: "ZAR",
  });

  const now = deps?.now ?? new Date();
  const isoDateStamp = now.toISOString().slice(0, 10);
  const compactDatePart = isoDateStamp.replace(/-/g, "");
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const newOrderNumber = `WTP-${compactDatePart}-${randomSuffix}`;

  const clonedConfig: DesignConfig = {
    ...srcConfig,
    width_mm: serverPricing.widthMm,
    height_mm: serverPricing.heightMm,
    material_id: serverPricing.materialKey,
    material_key: serverPricing.materialKey,
    orientation: serverPricing.orientation,
    quantity: serverPricing.quantity,
    customer_notes:
      input.customerNotesOverride?.trim() ??
      srcConfig.customer_notes ??
      `Reordered from ${sourceOrder.order_number}`,
  };

  const xeroPayload = buildXeroOrderPayload({
    orderNumber: newOrderNumber,
    user,
    product,
    pricing: serverPricing,
    issuedAt: now,
  });

  const { data: createdOrder, error: orderError } = await supabase
    .from("orders")
    .insert({
      order_number: newOrderNumber,
      user_id: sourceOrder.user_id,
      product_id: product.id,
      design_id: sourceOrder.design_id,
      status: "ORDER",
      config: clonedConfig,
      pricing_breakdown: serverPricing,
      xero_payload: xeroPayload,
      payment_status: "PAID_TEST",
    })
    .select("*")
    .single();

  if (orderError || !createdOrder) {
    throw new Error(
      `Failed to create reorder record: ${orderError?.message ?? "Unknown error"}`
    );
  }

  const productionManifest = buildProductionOutputManifest({
    orderNumber: createdOrder.order_number,
    division: product.division,
    product,
    config: clonedConfig,
    dateStamp: isoDateStamp,
    includeOutputSuffix: true,
  });

  const { data: initialProof, error: proofError } = await privilegedClient
    .from("proof_versions")
    .insert({
      order_id: createdOrder.id,
      version_number: 1,
      preview_url: productionManifest.pngPath,
      status: "PENDING",
      change_notes: `Proof v1 initialized from one-click reorder of ${sourceOrder.order_number}.`,
    })
    .select("*")
    .single();

  if (proofError) {
    throw new Error(
      `Failed to initialize reorder proof version: ${proofError.message}`
    );
  }

  const { data: productionOutput, error: outputError } = await privilegedClient
    .from("production_outputs")
    .insert({
      order_id: createdOrder.id,
      output_dir_name: productionManifest.outputDirName,
      pdf_path: productionManifest.pdfPath,
      png_path: productionManifest.pngPath,
      csv_zip_or_files: productionManifest.csvZipOrFiles,
      is_unlocked: false,
    })
    .select("*")
    .single();

  if (outputError) {
    throw new Error(
      `Failed to initialize reorder production output: ${outputError.message}`
    );
  }

  const notification = await dispatchNotification({
    eventType: "ORDER_REORDERED",
    recipientUserId: sourceOrder.user_id,
    recipientEmail: user.email,
    orderId: createdOrder.id,
    orderNumber: createdOrder.order_number,
    metadata: {
      status: "ORDER",
      proofVersionNumber: 1,
      proofStatus: "PENDING",
      division: product.division,
      grandTotal: serverPricing.grandTotal,
      currency: serverPricing.currency,
      sourceOrderId: sourceOrder.id,
    },
    now,
  });

  return {
    sourceOrderId: sourceOrder.id,
    sourceOrderNumber: sourceOrder.order_number,
    order: createdOrder as OrderRow,
    proofVersion: initialProof as ProofVersionRow,
    productionOutput: productionOutput as ProductionOutputRow,
    pricingBreakdown: serverPricing,
    xeroPayload,
    notification,
  };
}

// =============================================================================
// 2. CUSTOMER DASHBOARD DATA AGGREGATOR (STRICT CUSTOMER ISOLATION)
// =============================================================================

/**
 * Loads the strictly customer-scoped dataset for `/dashboard`:
 * - Only returns rows where `user_id === sessionUser.id`.
 * - Never exposes other customers' orders, designs, proofs, or internal admin production paths.
 */
export async function getCustomerDashboardDataset(
  deps?: OrderServiceDependencies
): Promise<CustomerDashboardDataset> {
  const { supabase, user } = await resolveServiceContext(deps)();

  if (!user) {
    throw new AuthError(
      "Authentication required to view the customer dashboard.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const [
    { data: ordersData, error: ordersErr },
    { data: designsData, error: designsErr },
    { data: productsData },
  ] = await Promise.all([
    supabase
      .from("orders")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("designs")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("products").select("*"),
  ]);

  if (ordersErr) {
    throw new Error(`Failed to fetch customer orders: ${ordersErr.message}`);
  }
  if (designsErr) {
    throw new Error(`Failed to fetch customer designs: ${designsErr.message}`);
  }

  // Enforce strict user_id filter in application memory as well as query level
  const ownOrders = ((ordersData ?? []) as OrderRow[]).filter(
    (o) => o.user_id === user.id
  );
  const ownDesigns = ((designsData ?? []) as DesignRow[]).filter(
    (d) => d.user_id === user.id
  );
  const productsMap = new Map<string, ProductRow>();
  for (const prod of (productsData ?? []) as ProductRow[]) {
    productsMap.set(prod.id, prod);
  }

  const orderItems: CustomerOrderViewItem[] = [];
  for (const ord of ownOrders) {
    const { data: proofs } = await supabase
      .from("proof_versions")
      .select("*")
      .eq("order_id", ord.id)
      .order("version_number", { ascending: true });

    const proofList = (proofs ?? []) as ProofVersionRow[];
    orderItems.push({
      order: ord,
      product: productsMap.get(ord.product_id) ?? null,
      proofVersions: proofList,
      hasApprovedProof: proofList.some((p) => p.status === "APPROVED"),
    });
  }

  return {
    profile: user.profile,
    orders: orderItems,
    savedDesigns: ownDesigns,
    notifications: getInAppNotificationsForUser(user.id),
  };
}

// =============================================================================
// 3. ADMIN PRODUCTION PIPELINE, FILTERING & ANALYTICS ENGINE
// =============================================================================

/**
 * Loads the complete Admin Production Console dataset, protected by `requireRole('admin')`.
 */
export async function getAdminProductionConsoleDataset(
  filters?: AdminJobFilterParams,
  deps?: OrderServiceDependencies
) {
  const { supabase, privilegedClient, user } =
    await resolveServiceContext(deps)();

  const admin =
    user && user.role === "admin"
      ? user
      : await requireRole(
          "admin",
          deps?.supabase ? { supabase: deps.supabase } : undefined
        );

  const [
    { data: ordersData, error: ordersErr },
    { data: productsData },
    { data: profilesData },
  ] = await Promise.all([
    privilegedClient
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase.from("products").select("*"),
    privilegedClient.from("profiles").select("id, email, full_name, role, created_at, updated_at"),
  ]);

  if (ordersErr) {
    throw new Error(`Failed to fetch admin order queue: ${ordersErr.message}`);
  }

  const productsMap = new Map<string, ProductRow>();
  for (const prod of (productsData ?? []) as ProductRow[]) {
    productsMap.set(prod.id, prod);
  }

  const profilesMap = new Map<string, ProfileRow>();
  for (const prof of (profilesData ?? []) as ProfileRow[]) {
    profilesMap.set(prof.id, prof);
  }

  const allOrders = (ordersData ?? []) as OrderRow[];
  const allJobs: AdminProductionJobItem[] = [];

  for (const ord of allOrders) {
    const [{ data: proofs }, { data: outputs }] = await Promise.all([
      privilegedClient
        .from("proof_versions")
        .select("*")
        .eq("order_id", ord.id)
        .order("version_number", { ascending: true }),
      privilegedClient
        .from("production_outputs")
        .select("*")
        .eq("order_id", ord.id),
    ]);

    const proofList = (proofs ?? []) as ProofVersionRow[];
    const outputList = (outputs ?? []) as ProductionOutputRow[];
    const latestProof =
      proofList.length > 0 ? proofList[proofList.length - 1] : null;
    const isProofApproved = proofList.some((p) => p.status === "APPROVED");
    const isUnlocked =
      isProofApproved &&
      outputList.length > 0 &&
      outputList.every((o) => o.is_unlocked === true);

    allJobs.push({
      order: ord,
      customer: profilesMap.get(ord.user_id) ?? null,
      product: productsMap.get(ord.product_id) ?? null,
      proofVersions: proofList,
      latestProof,
      isProofApproved,
      isUnlocked,
      productionOutputs: outputList,
    });
  }

  const analytics = computeAdminAnalyticsSummary(allJobs);
  const filteredJobs = filterAdminProductionJobs(allJobs, filters);

  return {
    admin: {
      id: admin.id,
      email: admin.email,
      role: admin.role,
    },
    jobs: filteredJobs,
    allJobsCount: allJobs.length,
    analytics,
  };
}

// =============================================================================
// 4. ADMIN PIPELINE STAGE PROGRESSION (`updateOrderPipelineStage`)
// =============================================================================

export interface UpdateOrderStageInput {
  orderId: string;
  nextStatus: OrderStatus;
}

/**
 * Advances or updates an order's pipeline stage (`QUOTE` -> `ORDER` -> `ARTWORK` -> `PROOF` -> `PRODUCTION` -> `COMPLETED`).
 * - Protected by `requireRole('admin')` (`401`/`403` for customers or unauthenticated users).
 * - Validates `nextStatus` is a valid `OrderStatus`.
 * - Enforces the strict proof approval gate when advancing to `'PRODUCTION'` or `'COMPLETED'`:
 *   if no proof version is `'APPROVED'` or `production_outputs.is_unlocked` is `false`, throws
 *   `403 PRODUCTION_LOCKED`.
 * - Dispatches a `PIPELINE_STAGE_CHANGED` notification to the order's customer.
 */
export async function updateOrderPipelineStage(
  input: UpdateOrderStageInput,
  deps?: OrderServiceDependencies
) {
  const { privilegedClient, user } = await resolveServiceContext(deps)();

  if (!user) {
    throw new AuthError(
      "Authentication required to update pipeline stage.",
      401,
      "UNAUTHENTICATED"
    );
  }

  if (user.role !== "admin") {
    throw new AuthError(
      `Forbidden: requires role [admin], but current role is '${user.role}'.`,
      403,
      "FORBIDDEN"
    );
  }

  if (!ORDER_STATUSES.includes(input.nextStatus)) {
    throw new ProofWorkflowError(
      `Invalid pipeline status '${String(input.nextStatus)}'. Allowed stages: [${ORDER_STATUSES.join(", ")}].`,
      400,
      "VALIDATION_ERROR"
    );
  }

  const { data: order, error: orderError } = await privilegedClient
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

  // Strict approval gate check before entering PRODUCTION or COMPLETED
  if (input.nextStatus === "PRODUCTION" || input.nextStatus === "COMPLETED") {
    const [{ data: proofs }, { data: outputs }] = await Promise.all([
      privilegedClient
        .from("proof_versions")
        .select("*")
        .eq("order_id", order.id),
      privilegedClient
        .from("production_outputs")
        .select("*")
        .eq("order_id", order.id),
    ]);

    const proofList = (proofs ?? []) as ProofVersionRow[];
    const outputList = (outputs ?? []) as ProductionOutputRow[];
    const hasApprovedProof = proofList.some((p) => p.status === "APPROVED");
    const isUnlocked =
      hasApprovedProof &&
      outputList.length > 0 &&
      outputList.every((o) => o.is_unlocked === true);

    if (!isUnlocked) {
      throw new ProofWorkflowError(
        `Cannot advance order '${order.order_number}' to '${input.nextStatus}' while digital proof is unapproved or production_outputs.is_unlocked is false.`,
        403,
        "PRODUCTION_LOCKED"
      );
    }
  }

  const previousStatus = order.status;
  const { data: updatedOrder, error: updateError } = await privilegedClient
    .from("orders")
    .update({ status: input.nextStatus })
    .eq("id", order.id)
    .select("*")
    .single();

  if (updateError || !updatedOrder) {
    throw new Error(
      `Failed to update order status: ${updateError?.message ?? "Unknown error"}`
    );
  }

  // Look up customer email for notification
  let recipientEmail = "customer@webtoprint.local";
  const { data: customerProfile } = await privilegedClient
    .from("profiles")
    .select("email")
    .eq("id", order.user_id)
    .maybeSingle<{ email: string }>();
  if (customerProfile?.email) {
    recipientEmail = customerProfile.email;
  }

  const notification = await dispatchNotification({
    eventType: "PIPELINE_STAGE_CHANGED",
    recipientUserId: order.user_id,
    recipientEmail,
    orderId: order.id,
    orderNumber: order.order_number,
    metadata: {
      status: input.nextStatus,
      previousStatus,
    },
    now: deps?.now,
  });

  return {
    order: updatedOrder as OrderRow,
    previousStatus,
    nextStatus: input.nextStatus,
    notification,
  };
}
