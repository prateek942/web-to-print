import { StorefrontWorkspace } from "@/components/storefront/StorefrontWorkspace";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import { getSessionUser } from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ProductRow, SessionUser } from "@/types";

export const dynamic = "force-dynamic";

async function loadStorefrontContext(): Promise<{
  products: readonly ProductRow[];
  sessionUser: Pick<SessionUser, "id" | "email" | "fullName" | "role"> | null;
}> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return {
      products: SEEDED_PRODUCTS_FALLBACK,
      sessionUser: null,
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const [{ data: dbProducts }, user] = await Promise.all([
      supabase
        .from("products")
        .select("*")
        .order("created_at", { ascending: true }),
      getSessionUser({ supabase }).catch(() => null),
    ]);

    const products =
      dbProducts && dbProducts.length > 0
        ? (dbProducts as unknown as ProductRow[])
        : SEEDED_PRODUCTS_FALLBACK;

    return {
      products,
      sessionUser: user
        ? {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            role: user.role,
          }
        : null,
    };
  } catch {
    return {
      products: SEEDED_PRODUCTS_FALLBACK,
      sessionUser: null,
    };
  }
}

export default async function HomePage() {
  const { products, sessionUser } = await loadStorefrontContext();

  return (
    <StorefrontWorkspace products={products} sessionUser={sessionUser} />
  );
}
