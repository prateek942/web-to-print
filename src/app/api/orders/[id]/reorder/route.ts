import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import { reorderExistingOrder } from "@/lib/orders/service";
import { PricingValidationError } from "@/lib/pricing";
import { ProofWorkflowError } from "@/lib/proofs/service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/orders/[id]/reorder
 * One-click reorder endpoint:
 * - Authenticates user and verifies they own the source order (or are admin).
 * - Clones the order's configuration & design with fresh server-recomputed pricing.
 * - Initializes Proof v1 (PENDING) and locked production_outputs.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id: sourceOrderId } = await context.params;

    let body: Record<string, unknown> = {};
    try {
      const rawText = await request.text();
      if (rawText.trim() !== "") {
        body = JSON.parse(rawText) as Record<string, unknown>;
      }
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "Request body must be valid JSON.",
          },
        },
        { status: 400 }
      );
    }

    const result = await reorderExistingOrder({
      sourceOrderId,
      quantityOverride:
        typeof body.quantity === "number" ? body.quantity : undefined,
      customerNotesOverride:
        typeof body.customerNotes === "string" ? body.customerNotes : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ProofWorkflowError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.statusCode }
      );
    }
    if (error instanceof PricingValidationError) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            field: error.field,
            message: error.message,
          },
        },
        { status: 400 }
      );
    }
    return handleAuthErrorResponse(error);
  }
}
