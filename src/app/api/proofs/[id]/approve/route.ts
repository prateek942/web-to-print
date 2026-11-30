import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import {
  ProofWorkflowError,
  reviewProofVersion,
  type ProofReviewAction,
} from "@/lib/proofs/service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/proofs/[id]/approve
 * Evaluates a proof version approval or revision request:
 * - Default action: `'APPROVE'` (sets `status = 'APPROVED'`, records `approved_by` and `approved_at`,
 *   and flips `production_outputs.is_unlocked = true` for the order).
 * - If `action: 'REQUEST_CHANGES'` (or `status: 'CHANGES_REQUESTED'`) is sent with `changeNotes`,
 *   records the change request, stages the next proof version (`v2`, `v3`, ...), and ensures
 *   `production_outputs.is_unlocked = false`.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id: proofId } = await context.params;

    let body: Record<string, unknown> = {};
    try {
      const text = await request.text();
      if (text.trim()) {
        body = JSON.parse(text) as Record<string, unknown>;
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

    let action: ProofReviewAction = "APPROVE";
    if (
      body.action === "REQUEST_CHANGES" ||
      body.status === "CHANGES_REQUESTED"
    ) {
      action = "REQUEST_CHANGES";
    }

    const result = await reviewProofVersion({
      proofId,
      action,
      changeNotes:
        typeof body.changeNotes === "string"
          ? body.changeNotes
          : typeof body.change_notes === "string"
            ? body.change_notes
            : undefined,
      nextPreviewUrl:
        typeof body.nextPreviewUrl === "string"
          ? body.nextPreviewUrl
          : undefined,
    });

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
