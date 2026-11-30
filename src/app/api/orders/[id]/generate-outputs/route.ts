import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import {
  CsvMergeValidationError,
  generateOrderProductionOutputs,
  type PlaceholderTextFitRule,
} from "@/lib/print-engine/generator";
import type { DesignerCanvasElement } from "@/lib/print-engine";
import { ProofWorkflowError } from "@/lib/proofs/service";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/orders/[id]/generate-outputs
 * Server-Side Production File & Variable CSV Merge Generator.
 * - Requires authenticated session (401 if unauthenticated).
 * - Requires order ownership or admin role (403 FORBIDDEN otherwise).
 * - Strictly enforces `production_outputs.is_unlocked === true` and an `APPROVED` proof version
 *   (returns `403 PRODUCTION_LOCKED` if locked).
 * - Generates PDF, PNG, and per-row CSV variable-data merge artifacts under
 *   `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output`.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id: orderId } = await context.params;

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

    const result = await generateOrderProductionOutputs({
      orderId,
      csvContent:
        typeof body.csvContent === "string" ? body.csvContent : undefined,
      requiredColumns: Array.isArray(body.requiredColumns)
        ? (body.requiredColumns as string[])
        : undefined,
      placeholderRules: Array.isArray(body.placeholderRules)
        ? (body.placeholderRules as PlaceholderTextFitRule[])
        : undefined,
      elements: Array.isArray(body.elements)
        ? (body.elements as DesignerCanvasElement[])
        : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ProofWorkflowError) {
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
          },
        },
        { status: error.statusCode }
      );
    }

    if (error instanceof CsvMergeValidationError) {
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
            rowNumber: error.rowNumber,
            column: error.column,
          },
        },
        { status: 400 }
      );
    }

    return handleAuthErrorResponse(error);
  }
}
