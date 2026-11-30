import { AuthError, getSessionUser } from "@/lib/supabase/auth";
import {
  createSupabaseServerClient,
  createSupabaseServiceRoleClient,
} from "@/lib/supabase/server";
import { dispatchNotification } from "@/lib/notifications";
import type {
  Database,
  OrderRow,
  ProductionOutputRow,
  ProofVersionRow,
  SessionUser,
} from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export class ProofWorkflowError extends Error {
  public readonly statusCode: 400 | 403 | 404 | 409;
  public readonly code:
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "FORBIDDEN"
    | "PRODUCTION_LOCKED"
    | "CONFLICT";

  constructor(
    message: string,
    statusCode: 400 | 403 | 404 | 409,
    code:
      | "VALIDATION_ERROR"
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "PRODUCTION_LOCKED"
      | "CONFLICT"
  ) {
    super(message);
    this.name = "ProofWorkflowError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ProofServiceDependencies {
  supabase?: SupabaseClient<Database>;
  adminSupabase?: SupabaseClient<Database>;
  sessionUser?: SessionUser | null;
  now?: Date;
}

function resolveClients(deps?: ProofServiceDependencies) {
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

    if (!user) {
      throw new AuthError(
        "Authentication required to access proof workflows.",
        401,
        "UNAUTHENTICATED"
      );
    }

    return { supabase, privilegedClient, user };
  };
}

/**
 * Verifies the caller owns the target order or is an admin.
 */
async function loadAuthorizedOrder(
  orderId: string,
  supabase: SupabaseClient<Database>,
  user: SessionUser
): Promise<OrderRow> {
  const { data: order, error } = await supabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle<OrderRow>();

  if (error) {
    throw new Error(`Failed to fetch order: ${error.message}`);
  }

  if (!order) {
    throw new ProofWorkflowError(
      `Order '${orderId}' was not found.`,
      404,
      "NOT_FOUND"
    );
  }

  if (user.role !== "admin" && order.user_id !== user.id) {
    throw new AuthError(
      "Forbidden: you do not have access to this order.",
      403,
      "FORBIDDEN"
    );
  }

  return order;
}

/**
 * Lists all proof versions and production output gate status for an order.
 */
export async function listOrderProofsAndOutputGate(
  orderId: string,
  deps?: ProofServiceDependencies
) {
  const { supabase, privilegedClient, user } = await resolveClients(deps)();
  const order = await loadAuthorizedOrder(orderId, supabase, user);

  const { data: proofs, error: proofsError } = await supabase
    .from("proof_versions")
    .select("*")
    .eq("order_id", order.id)
    .order("version_number", { ascending: true });

  if (proofsError) {
    throw new Error(`Failed to fetch proof versions: ${proofsError.message}`);
  }

  const { data: outputs, error: outputsError } = await privilegedClient
    .from("production_outputs")
    .select("*")
    .eq("order_id", order.id)
    .order("generated_at", { ascending: false });

  if (outputsError) {
    throw new Error(
      `Failed to fetch production output status: ${outputsError.message}`
    );
  }

  const proofList = (proofs ?? []) as ProofVersionRow[];
  const outputList = (outputs ?? []) as ProductionOutputRow[];
  const hasApprovedProof = proofList.some((p) => p.status === "APPROVED");
  const isUnlocked =
    hasApprovedProof && outputList.some((o) => o.is_unlocked === true);

  return {
    order,
    proofVersions: proofList,
    hasApprovedProof,
    isUnlocked,
    // Only expose production file paths when unlocked or to admins
    productionOutputs:
      isUnlocked || user.role === "admin"
        ? outputList
        : outputList.map((o) => ({
            id: o.id,
            order_id: o.order_id,
            output_dir_name: o.output_dir_name,
            pdf_path: "[LOCKED_UNTIL_PROOF_APPROVED]",
            png_path: "[LOCKED_UNTIL_PROOF_APPROVED]",
            csv_zip_or_files: [],
            is_unlocked: false,
            generated_at: o.generated_at,
          })),
  };
}

/**
 * Stages a new proof version (`vN+1`) for an order (e.g., when submitting a design snapshot
 * or uploading a revised proof). Any new unapproved proof version resets the production gate
 * (`production_outputs.is_unlocked = false`) until a proof is approved.
 */
export async function createOrderProofVersion(
  params: {
    orderId: string;
    previewUrl: string;
    changeNotes?: string | null;
    designId?: string | null;
  },
  deps?: ProofServiceDependencies
) {
  const { supabase, privilegedClient, user } = await resolveClients(deps)();
  const order = await loadAuthorizedOrder(params.orderId, supabase, user);

  const previewUrl = (params.previewUrl ?? "").trim();
  if (!previewUrl) {
    throw new ProofWorkflowError(
      "A valid 'previewUrl' is required to create a proof version.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const { data: existingProofs, error: existingError } = await supabase
    .from("proof_versions")
    .select("*")
    .eq("order_id", order.id)
    .order("version_number", { ascending: false });

  if (existingError) {
    throw new Error(
      `Failed to inspect existing proof versions: ${existingError.message}`
    );
  }

  const latestVersion =
    existingProofs && existingProofs.length > 0
      ? (existingProofs[0] as ProofVersionRow).version_number
      : 0;
  const nextVersionNumber = latestVersion + 1;

  // Insert next PENDING proof version
  const { data: createdProof, error: insertError } = await privilegedClient
    .from("proof_versions")
    .insert({
      order_id: order.id,
      version_number: nextVersionNumber,
      preview_url: previewUrl,
      status: "PENDING",
      change_notes: params.changeNotes?.trim() || null,
      approved_by: null,
      approved_at: null,
    })
    .select("*")
    .single();

  if (insertError || !createdProof) {
    throw new Error(
      `Failed to create proof version v${nextVersionNumber}: ${insertError?.message ?? "Unknown error"}`
    );
  }

  // Enforce strict approval gate: staging a new PENDING proof locks production_outputs
  // and ensures order status is 'PROOF'
  await privilegedClient
    .from("production_outputs")
    .update({ is_unlocked: false })
    .eq("order_id", order.id);

  await privilegedClient
    .from("orders")
    .update({
      status: "PROOF",
      ...(params.designId ? { design_id: params.designId } : {}),
    })
    .eq("id", order.id);

  const notification = await dispatchNotification({
    eventType: "PROOF_STAGED",
    recipientUserId: order.user_id,
    recipientEmail: user.email,
    orderId: order.id,
    orderNumber: order.order_number,
    metadata: {
      status: "PROOF",
      proofVersionNumber: nextVersionNumber,
      proofStatus: "PENDING",
      changeNotes: params.changeNotes ?? null,
    },
    now: deps?.now,
  });

  return {
    proofVersion: createdProof as ProofVersionRow,
    isUnlocked: false,
    notification,
  };
}

export type ProofReviewAction = "APPROVE" | "REQUEST_CHANGES";

export interface ReviewProofInput {
  proofId: string;
  action: ProofReviewAction;
  changeNotes?: string;
  nextPreviewUrl?: string;
}

/**
 * Processes either a customer/admin proof approval (`APPROVE`) or a revision request (`REQUEST_CHANGES`):
 * - `APPROVE`:
 *   - Marks target proof version as `'APPROVED'` with `approved_by` and `approved_at`.
 *   - Unlocks `production_outputs` (`is_unlocked = true`) for that order.
 *   - Advances `orders.status` to `'PRODUCTION'`.
 * - `REQUEST_CHANGES`:
 *   - Requires non-empty `changeNotes`.
 *   - Marks target proof version as `'CHANGES_REQUESTED'` with `change_notes` (and resets any prior approvals on that order).
 *   - Automatically stages the next proof version (`vN+1`, `'PENDING'`) so the designer/press queue can iterate immediately.
 *   - Strictly forces `production_outputs.is_unlocked = false` and sets `orders.status = 'ARTWORK'`.
 */
export async function reviewProofVersion(
  input: ReviewProofInput,
  deps?: ProofServiceDependencies
) {
  const { supabase, privilegedClient, user } = await resolveClients(deps)();
  const now = deps?.now ?? new Date();

  const { data: targetProof, error: proofError } = await supabase
    .from("proof_versions")
    .select("*")
    .eq("id", input.proofId)
    .maybeSingle<ProofVersionRow>();

  if (proofError) {
    throw new Error(`Failed to fetch proof version: ${proofError.message}`);
  }

  if (!targetProof) {
    throw new ProofWorkflowError(
      `Proof version '${input.proofId}' was not found.`,
      404,
      "NOT_FOUND"
    );
  }

  const order = await loadAuthorizedOrder(
    targetProof.order_id,
    supabase,
    user
  );

  if (input.action === "APPROVE") {
    const approvedAtIso = now.toISOString();

    const { data: approvedProof, error: approveError } = await privilegedClient
      .from("proof_versions")
      .update({
        status: "APPROVED",
        approved_by: user.id,
        approved_at: approvedAtIso,
        ...(input.changeNotes?.trim()
          ? { change_notes: input.changeNotes.trim() }
          : {}),
      })
      .eq("id", targetProof.id)
      .select("*")
      .single();

    if (approveError || !approvedProof) {
      throw new Error(
        `Failed to approve proof version: ${approveError?.message ?? "Unknown error"}`
      );
    }

    // Unlock production_outputs for this order
    const { data: unlockedOutputs, error: unlockError } =
      await privilegedClient
        .from("production_outputs")
        .update({ is_unlocked: true })
        .eq("order_id", order.id)
        .select("*");

    if (unlockError) {
      throw new Error(
        `Failed to unlock production outputs: ${unlockError.message}`
      );
    }

    // Advance order status to PRODUCTION
    const { data: updatedOrder } = await privilegedClient
      .from("orders")
      .update({ status: "PRODUCTION" })
      .eq("id", order.id)
      .select("*")
      .single();

    const notification = await dispatchNotification({
      eventType: "PROOF_APPROVED",
      recipientUserId: order.user_id,
      recipientEmail: user.email,
      orderId: order.id,
      orderNumber: order.order_number,
      metadata: {
        status: "PRODUCTION",
        previousStatus: order.status,
        proofVersionNumber: targetProof.version_number,
        proofStatus: "APPROVED",
      },
      now,
    });

    return {
      action: "APPROVE" as const,
      proofVersion: approvedProof as ProofVersionRow,
      nextProofVersion: null,
      isUnlocked: true,
      productionOutputs: (unlockedOutputs ?? []) as ProductionOutputRow[],
      order: (updatedOrder ?? {
        ...order,
        status: "PRODUCTION",
      }) as OrderRow,
      notification,
    };
  }

  if (input.action === "REQUEST_CHANGES") {
    const trimmedNotes = (input.changeNotes ?? "").trim();
    if (!trimmedNotes) {
      throw new ProofWorkflowError(
        "Change notes ('changeNotes') are required when requesting proof revisions.",
        400,
        "VALIDATION_ERROR"
      );
    }

    // 1. Mark target proof version as CHANGES_REQUESTED
    const { data: updatedProof, error: updateError } = await privilegedClient
      .from("proof_versions")
      .update({
        status: "CHANGES_REQUESTED",
        change_notes: trimmedNotes,
        approved_by: null,
        approved_at: null,
      })
      .eq("id", targetProof.id)
      .select("*")
      .single();

    if (updateError || !updatedProof) {
      throw new Error(
        `Failed to record proof revision request: ${updateError?.message ?? "Unknown error"}`
      );
    }

    // 2. If any other proof on this order was previously APPROVED, revoke its approval so no proof is APPROVED
    await privilegedClient
      .from("proof_versions")
      .update({
        status: "CHANGES_REQUESTED",
        approved_by: null,
        approved_at: null,
      })
      .eq("order_id", order.id)
      .eq("status", "APPROVED");

    // 3. Stage the next proof version (vN+1) in PENDING status
    const { data: allProofs } = await privilegedClient
      .from("proof_versions")
      .select("*")
      .eq("order_id", order.id)
      .order("version_number", { ascending: false });

    const maxVersion =
      allProofs && allProofs.length > 0
        ? Math.max(
            ...(allProofs as ProofVersionRow[]).map((p) => p.version_number)
          )
        : targetProof.version_number;
    const nextVersionNumber = maxVersion + 1;

    const nextPreviewUrl =
      input.nextPreviewUrl?.trim() ||
      targetProof.preview_url.replace(
        /(-v\d+)?(\.[a-zA-Z]+)$/,
        `-v${nextVersionNumber}$2`
      );

    const { data: stagedNextProof, error: stageError } = await privilegedClient
      .from("proof_versions")
      .insert({
        order_id: order.id,
        version_number: nextVersionNumber,
        preview_url: nextPreviewUrl,
        status: "PENDING",
        change_notes: `Staged v${nextVersionNumber} following revision request on v${targetProof.version_number}: ${trimmedNotes}`,
        approved_by: null,
        approved_at: null,
      })
      .select("*")
      .single();

    if (stageError || !stagedNextProof) {
      throw new Error(
        `Failed to stage next proof version v${nextVersionNumber}: ${stageError?.message ?? "Unknown error"}`
      );
    }

    // 4. Enforce strict approval gate: force production_outputs.is_unlocked = false
    const { data: lockedOutputs, error: lockError } = await privilegedClient
      .from("production_outputs")
      .update({ is_unlocked: false })
      .eq("order_id", order.id)
      .select("*");

    if (lockError) {
      throw new Error(
        `Failed to lock production outputs after change request: ${lockError.message}`
      );
    }

    const { data: updatedOrder } = await privilegedClient
      .from("orders")
      .update({ status: "ARTWORK" })
      .eq("id", order.id)
      .select("*")
      .single();

    const notification = await dispatchNotification({
      eventType: "PROOF_CHANGES_REQUESTED",
      recipientUserId: order.user_id,
      recipientEmail: user.email,
      orderId: order.id,
      orderNumber: order.order_number,
      metadata: {
        status: "ARTWORK",
        previousStatus: order.status,
        proofVersionNumber: targetProof.version_number,
        proofStatus: "CHANGES_REQUESTED",
        changeNotes: trimmedNotes,
      },
      now,
    });

    return {
      action: "REQUEST_CHANGES" as const,
      proofVersion: updatedProof as ProofVersionRow,
      nextProofVersion: stagedNextProof as ProofVersionRow,
      isUnlocked: false,
      productionOutputs: (lockedOutputs ?? []) as ProductionOutputRow[],
      order: (updatedOrder ?? {
        ...order,
        status: "ARTWORK",
      }) as OrderRow,
      notification,
    };
  }

  throw new ProofWorkflowError(
    `Unsupported proof review action '${String(input.action)}'. Use 'APPROVE' or 'REQUEST_CHANGES'.`,
    400,
    "VALIDATION_ERROR"
  );
}

/**
 * Strict Production Output Gate Check:
 * Verifies that at least one proof version for `orderId` has `status === 'APPROVED'`
 * AND `production_outputs.is_unlocked === true`.
 * Throws `ProofWorkflowError` with `statusCode: 403` (`PRODUCTION_LOCKED`) when locked.
 */
export async function getUnlockedProductionOutputs(
  orderId: string,
  deps?: ProofServiceDependencies
) {
  const { supabase, privilegedClient, user } = await resolveClients(deps)();
  const order = await loadAuthorizedOrder(orderId, supabase, user);

  const { data: proofs, error: proofsError } = await privilegedClient
    .from("proof_versions")
    .select("*")
    .eq("order_id", order.id)
    .order("version_number", { ascending: false });

  if (proofsError) {
    throw new Error(`Failed to verify proof status: ${proofsError.message}`);
  }

  const proofList = (proofs ?? []) as ProofVersionRow[];
  const approvedProof = proofList.find((p) => p.status === "APPROVED");

  const { data: outputs, error: outputsError } = await privilegedClient
    .from("production_outputs")
    .select("*")
    .eq("order_id", order.id);

  if (outputsError) {
    throw new Error(
      `Failed to fetch production outputs: ${outputsError.message}`
    );
  }

  const outputList = (outputs ?? []) as ProductionOutputRow[];
  const allUnlocked =
    outputList.length > 0 && outputList.every((o) => o.is_unlocked === true);

  if (!approvedProof || !allUnlocked) {
    throw new ProofWorkflowError(
      "Production output files are LOCKED. A digital proof version must be explicitly APPROVED before production files (PDF, PNG, CSV/ZIP) can be unlocked or downloaded.",
      403,
      "PRODUCTION_LOCKED"
    );
  }

  return {
    order,
    approvedProof,
    isUnlocked: true,
    productionOutputs: outputList,
  };
}
