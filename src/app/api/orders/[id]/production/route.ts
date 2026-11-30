import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import {
  getUnlockedProductionOutputs,
  ProofWorkflowError,
} from "@/lib/proofs/service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/orders/[id]/production
 * Strict Approval Gate endpoint for accessing print-ready production output files.
 * Returns `403 PRODUCTION_LOCKED` whenever no proof version is `'APPROVED'` or
 * `production_outputs.is_unlocked === false`.
 */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id: orderId } = await context.params;
    const result = await getUnlockedProductionOutputs(orderId);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ProofWorkflowError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.statusCode }
      );
    }
    return handleAuthErrorResponse(error);
  }
}
