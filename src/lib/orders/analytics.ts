import {
  PRODUCT_DIVISIONS,
  type DesignRow,
  type OrderRow,
  type OrderStatus,
  type ProductDivision,
  type ProductionOutputRow,
  type ProductRow,
  type ProfileRow,
  type ProofVersionRow,
} from "@/types";
import type { NotificationRecord } from "@/lib/notifications";

export interface CustomerOrderViewItem {
  order: OrderRow;
  product: ProductRow | null;
  proofVersions: ProofVersionRow[];
  hasApprovedProof: boolean;
}

export interface CustomerDashboardDataset {
  profile: ProfileRow;
  orders: CustomerOrderViewItem[];
  savedDesigns: DesignRow[];
  notifications: NotificationRecord[];
}

export interface AdminJobFilterParams {
  search?: string;
  status?: OrderStatus | "ALL";
  division?: ProductDivision | "ALL";
  customer?: string;
  dateFrom?: string;
  dateTo?: string;
  archivedOnly?: boolean;
}

export interface AdminProductionJobItem {
  order: OrderRow;
  customer: Pick<ProfileRow, "id" | "email" | "full_name"> | null;
  product: ProductRow | null;
  proofVersions: ProofVersionRow[];
  latestProof: ProofVersionRow | null;
  isProofApproved: boolean;
  isUnlocked: boolean;
  productionOutputs: ProductionOutputRow[];
}

export interface DivisionAnalyticsBreakdown {
  division: ProductDivision;
  orderCount: number;
  revenueTotal: number;
}

export interface AdminAnalyticsSummary {
  totalOrders: number;
  activeQueueCount: number;
  completedArchivedCount: number;
  totalRevenue: number;
  currency: string;
  byDivision: DivisionAnalyticsBreakdown[];
}

/**
 * Computes analytics totals (total orders, total revenue, active vs completed counts,
 * and breakdown across all 6 product divisions) from a list of admin job items.
 */
export function computeAdminAnalyticsSummary(
  jobs: readonly AdminProductionJobItem[],
  currency = "ZAR"
): AdminAnalyticsSummary {
  const byDivisionMap = new Map<
    ProductDivision,
    { orderCount: number; revenueTotal: number }
  >();

  for (const div of PRODUCT_DIVISIONS) {
    byDivisionMap.set(div, { orderCount: 0, revenueTotal: 0 });
  }

  let totalRevenue = 0;
  let completedArchivedCount = 0;
  let activeQueueCount = 0;

  for (const job of jobs) {
    const orderTotal = Number(
      job.order.pricing_breakdown?.grandTotal ??
        job.order.pricing_breakdown?.total ??
        0
    );
    const safeOrderTotal = Number.isFinite(orderTotal) ? orderTotal : 0;
    totalRevenue = Number((totalRevenue + safeOrderTotal).toFixed(2));

    if (job.order.status === "COMPLETED") {
      completedArchivedCount += 1;
    } else {
      activeQueueCount += 1;
    }

    const division = job.product?.division;
    if (division && byDivisionMap.has(division)) {
      const current = byDivisionMap.get(division)!;
      current.orderCount += 1;
      current.revenueTotal = Number(
        (current.revenueTotal + safeOrderTotal).toFixed(2)
      );
    }
  }

  const byDivision: DivisionAnalyticsBreakdown[] = PRODUCT_DIVISIONS.map(
    (division) => {
      const entry = byDivisionMap.get(division)!;
      return {
        division,
        orderCount: entry.orderCount,
        revenueTotal: entry.revenueTotal,
      };
    }
  );

  return {
    totalOrders: jobs.length,
    activeQueueCount,
    completedArchivedCount,
    totalRevenue,
    currency,
    byDivision,
  };
}

/**
 * Pure filter helper for the Admin Production Job Queue.
 */
export function filterAdminProductionJobs(
  jobs: readonly AdminProductionJobItem[],
  filters?: AdminJobFilterParams
): AdminProductionJobItem[] {
  if (!filters) return [...jobs];

  const searchLower = (filters.search ?? "").trim().toLowerCase();
  const customerLower = (filters.customer ?? "").trim().toLowerCase();
  const statusFilter =
    filters.status && filters.status !== "ALL" ? filters.status : null;
  const divisionFilter =
    filters.division && filters.division !== "ALL" ? filters.division : null;
  const dateFromMs = filters.dateFrom
    ? new Date(filters.dateFrom).getTime()
    : null;
  const dateToMs = filters.dateTo
    ? new Date(
        filters.dateTo.length === 10
          ? `${filters.dateTo}T23:59:59.999Z`
          : filters.dateTo
      ).getTime()
    : null;

  return jobs.filter((job) => {
    if (filters.archivedOnly && job.order.status !== "COMPLETED") {
      return false;
    }

    if (statusFilter && job.order.status !== statusFilter) {
      return false;
    }

    if (divisionFilter && job.product?.division !== divisionFilter) {
      return false;
    }

    if (customerLower) {
      const email = (job.customer?.email ?? "").toLowerCase();
      const fullName = (job.customer?.full_name ?? "").toLowerCase();
      const userId = job.order.user_id.toLowerCase();
      if (
        !email.includes(customerLower) &&
        !fullName.includes(customerLower) &&
        !userId.includes(customerLower)
      ) {
        return false;
      }
    }

    if (dateFromMs && !Number.isNaN(dateFromMs)) {
      const createdMs = new Date(job.order.created_at).getTime();
      if (createdMs < dateFromMs) return false;
    }

    if (dateToMs && !Number.isNaN(dateToMs)) {
      const createdMs = new Date(job.order.created_at).getTime();
      if (createdMs > dateToMs) return false;
    }

    if (searchLower) {
      const orderNum = job.order.order_number.toLowerCase();
      const email = (job.customer?.email ?? "").toLowerCase();
      const fullName = (job.customer?.full_name ?? "").toLowerCase();
      const productName = (job.product?.name ?? "").toLowerCase();
      const productSlug = (job.product?.slug ?? "").toLowerCase();
      if (
        !orderNum.includes(searchLower) &&
        !email.includes(searchLower) &&
        !fullName.includes(searchLower) &&
        !productName.includes(searchLower) &&
        !productSlug.includes(searchLower)
      ) {
        return false;
      }
    }

    return true;
  });
}
