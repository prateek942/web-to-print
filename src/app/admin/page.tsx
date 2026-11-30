import { redirect } from "next/navigation";
import { AdminProductionConsole } from "@/components/admin/AdminProductionConsole";
import { getAdminProductionConsoleDataset } from "@/lib/orders/service";
import { AuthError } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function AdminConsolePage() {
  try {
    const dataset = await getAdminProductionConsoleDataset();

    return (
      <AdminProductionConsole
        initialJobs={dataset.jobs}
        adminUser={dataset.admin}
      />
    );
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.statusCode === 401) {
        redirect("/login?reason=auth_required&next=%2Fadmin");
      }
      if (error.statusCode === 403) {
        redirect("/dashboard?error=forbidden");
      }
    }
    throw error;
  }
}
