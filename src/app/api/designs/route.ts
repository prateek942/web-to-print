import { NextResponse } from "next/server";
import {
  AuthError,
  handleAuthErrorResponse,
  requireRole,
} from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { processSaveDesign } from "@/lib/orders/service";

export async function GET() {
  try {
    const user = await requireRole(["customer", "admin"]);
    const supabase = await createSupabaseServerClient();

    const { data: designs, error } = await supabase
      .from("designs")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: { code: "DB_ERROR", message: error.message } },
        { status: 500 }
      );
    }

    return NextResponse.json({
      user: { id: user.id, email: user.email, role: user.role },
      designs: designs ?? [],
    });
  } catch (error) {
    return handleAuthErrorResponse(error);
  }
}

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

    const result = await processSaveDesign(rawBody);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthErrorResponse(error);
    }
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            error instanceof Error ? error.message : "Failed to save design.",
        },
      },
      { status: 400 }
    );
  }
}
