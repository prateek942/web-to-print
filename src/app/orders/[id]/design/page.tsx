import { PrintDesignerStudio } from "@/components/designer/PrintDesignerStudio";
import { SEEDED_PRODUCTS_FALLBACK } from "@/lib/catalog/divisions";
import { getSessionUser } from "@/lib/supabase/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  OrderRow,
  ProductionOutputRow,
  ProductRow,
  ProofVersionRow,
} from "@/types";

export const dynamic = "force-dynamic";

interface OrderDesignPageProps {
  params: Promise<{ id: string }>;
}

export default async function OrderDesignStudioPage({
  params,
}: OrderDesignPageProps) {
  const { id: orderId } = await params;

  let products: readonly ProductRow[] = SEEDED_PRODUCTS_FALLBACK;
  let sessionUser = null;
  let order: OrderRow | null = null;
  let proofVersions: ProofVersionRow[] = [];
  let productionOutputs: ProductionOutputRow[] = [];

  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    try {
      const supabase = await createSupabaseServerClient();
      const [{ data: dbProducts }, user, { data: dbOrder }] = await Promise.all([
        supabase
          .from("products")
          .select("*")
          .order("created_at", { ascending: true }),
        getSessionUser({ supabase }).catch(() => null),
        supabase
          .from("orders")
          .select("*")
          .eq("id", orderId)
          .maybeSingle<OrderRow>(),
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
      if (dbOrder) {
        order = dbOrder;
        const [{ data: dbProofs }, { data: dbOutputs }] = await Promise.all([
          supabase
            .from("proof_versions")
            .select("*")
            .eq("order_id", dbOrder.id)
            .order("version_number", { ascending: true }),
          supabase
            .from("production_outputs")
            .select("*")
            .eq("order_id", dbOrder.id),
        ]);
        proofVersions = (dbProofs ?? []) as ProofVersionRow[];
        productionOutputs = (dbOutputs ?? []) as ProductionOutputRow[];
      }
    } catch {
      // Fallback to seeded demo state
    }
  }

  return (
    <PrintDesignerStudio
      products={products}
      initialOrder={order}
      initialProofVersions={proofVersions}
      initialProductionOutputs={productionOutputs}
      sessionUser={sessionUser}
    />
  );
}
