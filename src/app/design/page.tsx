import { PrintDesignerStudio } from "@/components/designer/PrintDesignerStudio";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import { getSessionUser } from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  PRODUCT_DIVISIONS,
  type ProductDivision,
  type ProductRow,
} from "@/types";

export const dynamic = "force-dynamic";

interface DesignPageProps {
  searchParams: Promise<{ division?: string }>;
}

export default async function DesignStudioPage({
  searchParams,
}: DesignPageProps) {
  const params = await searchParams;
  const requestedDivision =
    params.division &&
    PRODUCT_DIVISIONS.includes(params.division as ProductDivision)
      ? (params.division as ProductDivision)
      : "race_event_numbers";

  let products: readonly ProductRow[] = SEEDED_PRODUCTS_FALLBACK;
  let sessionUser = null;

  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    try {
      const supabase = await createSupabaseServerClient();
      const [{ data: dbProducts }, user] = await Promise.all([
        supabase
          .from("products")
          .select("*")
          .order("created_at", { ascending: true }),
        getSessionUser({ supabase }).catch(() => null),
      ]);

      if (dbProducts && dbProducts.length > 0) {
        products = dbProducts as unknown as ProductRow[];
      }
      if (user) {
        sessionUser = {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        };
      }
    } catch {
      // Fallback to seeded catalog
    }
  }

  return (
    <PrintDesignerStudio
      products={products}
      initialDivision={requestedDivision}
      sessionUser={sessionUser}
    />
  );
}
