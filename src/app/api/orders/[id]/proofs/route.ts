import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import {
  createOrderProofVersion,
  listOrderProofsAndOutputGate,
  ProofWorkflowError,
  reviewProofVersion,
  type ProofReviewAction,
} from "@/lib/proofs/service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/orders/[id]/proofs
 * Lists all proof versions for an order and returns the current production approval gate state.
 */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id: orderId } = await context.params;
    const result = await listOrderProofsAndOutputGate(orderId);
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

/**
 * POST /api/orders/[id]/proofs
 * Supports either:
 * 1) Reviewing an existing proof version when `proofId` and `action` ('APPROVE' | 'REQUEST_CHANGES') are provided.
 * 2) Staging a new proof version (`vN+1`, 'PENDING') when `previewUrl` is provided.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id: orderId } = await context.params;
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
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

    if (typeof body.proofId === "string" && typeof body.action === "string") {
      const reviewResult = await reviewProofVersion({
        proofId: body.proofId,
        action: body.action as ProofReviewAction,
        changeNotes:
          typeof body.changeNotes === "string" ? body.changeNotes : undefined,
        nextPreviewUrl:
          typeof body.nextPreviewUrl === "string"
            ? body.nextPreviewUrl
            : undefined,
      });
      return NextResponse.json(reviewResult);
    }

    const createResult = await createOrderProofVersion({
      orderId,
      previewUrl: typeof body.previewUrl === "string" ? body.previewUrl : "",
      changeNotes:
        typeof body.changeNotes === "string" ? body.changeNotes : null,
      designId: typeof body.designId === "string" ? body.designId : null,
    });

    return NextResponse.json(createResult, { status: 201 });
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
