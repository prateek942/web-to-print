import { NextResponse } from "next/server";
import { handleAuthErrorResponse } from "@/lib/supabase/auth";
import {
  getAdminProductionConsoleDataset,
  type AdminJobFilterParams,
} from "@/lib/orders/service";
import {
  ORDER_STATUSES,
  PRODUCT_DIVISIONS,
  type OrderStatus,
  type ProductDivision,
} from "@/types";

/**
 * Admin-only orders & production queue endpoint (`GET /api/admin/orders`):
 * - Blocks unauthenticated requests with 401 UNAUTHENTICATED
 * - Blocks authenticated customers with 403 FORBIDDEN
 * - Supports query filters: `search`, `status`, `division`, `customer`, `dateFrom`, `dateTo`, `archivedOnly`
 * - Returns jobs with proof/lock status and division revenue analytics summary
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const divisionParam = searchParams.get("division");

    const filters: AdminJobFilterParams = {
      search: searchParams.get("search") ?? undefined,
      status:
        statusParam && ORDER_STATUSES.includes(statusParam as OrderStatus)
          ? (statusParam as OrderStatus)
          : "ALL",
      division:
        divisionParam &&
        PRODUCT_DIVISIONS.includes(divisionParam as ProductDivision)
          ? (divisionParam as ProductDivision)
          : "ALL",
      customer: searchParams.get("customer") ?? undefined,
      dateFrom: searchParams.get("dateFrom") ?? undefined,
      dateTo: searchParams.get("dateTo") ?? undefined,
      archivedOnly: searchParams.get("archivedOnly") === "true",
    };

    const dataset = await getAdminProductionConsoleDataset(filters);

    return NextResponse.json({
      admin: dataset.admin,
      orders: dataset.jobs.map((j) => j.order),
      jobs: dataset.jobs,
      analytics: dataset.analytics,
    });
  } catch (error) {
    return handleAuthErrorResponse(error);
  }
}
