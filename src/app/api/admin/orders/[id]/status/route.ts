import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import { updateOrderPipelineStage } from "@/lib/orders/service";
import { ProofWorkflowError } from "@/lib/proofs/service";
import type { OrderStatus } from "@/types";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function handleStageUpdate(request: Request, context: RouteContext) {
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

    const nextStatus = (body.status ?? body.nextStatus) as OrderStatus;
    const result = await updateOrderPipelineStage({
      orderId,
      nextStatus,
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

export async function PATCH(request: Request, context: RouteContext) {
  return handleStageUpdate(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return handleStageUpdate(request, context);
}
