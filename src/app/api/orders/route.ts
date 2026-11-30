import { NextResponse } from "next/server";
import { handleAuthErrorResponse, requireRole } from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PricingValidationError } from "@/lib/pricing";
import { processServerAuthoritativeOrderCheckout } from "@/lib/orders/service";

/**
 * Customer / Authenticated orders list endpoint:
 * Blocks unauthenticated users (401). Allows authenticated 'customer' and 'admin' users.
 * RLS ensures customers only see their own rows.
 */
export async function GET() {
  try {
    const user = await requireRole(["customer", "admin"]);
    const supabase = await createSupabaseServerClient();

    const { data: orders, error } = await supabase
      .from("orders")
      .select(
        "id, order_number, user_id, product_id, design_id, status, config, pricing_breakdown, payment_status, created_at"
      )
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: { code: "DB_ERROR", message: error.message } },
        { status: 500 }
      );
    }

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      orders: orders ?? [],
    });
  } catch (error) {
    return handleAuthErrorResponse(error);
  }
}

/**
 * Server-Authoritative Order Checkout Endpoint (`POST /api/orders`)
 */
export async function POST(request: Request) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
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

    const result = await processServerAuthoritativeOrderCheckout(rawBody);

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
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
