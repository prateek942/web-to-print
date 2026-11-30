import { redirect } from "next/navigation";
import { CustomerDashboardWorkspace } from "@/components/dashboard/CustomerDashboardWorkspace";
import { getCustomerDashboardDataset } from "@/lib/orders/service";
import { AuthError } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function CustomerDashboardPage() {
  try {
    const dataset = await getCustomerDashboardDataset();

    return <CustomerDashboardWorkspace initialDataset={dataset} />;
  } catch (error) {
    if (error instanceof AuthError && error.statusCode === 401) {
      redirect("/login?reason=auth_required&next=%2Fdashboard");
    }
    throw error;
  }
}
