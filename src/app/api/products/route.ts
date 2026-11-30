import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRODUCT_DIVISIONS, type ProductDivision } from "@/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const divisionParam = searchParams.get("division");

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("products")
    .select("*")
    .order("division", { ascending: true });

  if (
    divisionParam &&
    PRODUCT_DIVISIONS.includes(divisionParam as ProductDivision)
  ) {
    query = query.eq("division", divisionParam as ProductDivision);
  }

  const { data: products, error } = await query;

  if (error) {
    return NextResponse.json(
      { error: { code: "DB_ERROR", message: error.message } },
      { status: 500 }
    );
  }

  return NextResponse.json({ products: products ?? [] });
}
