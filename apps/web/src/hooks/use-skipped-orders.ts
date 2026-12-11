/**
 * What: Reads the orders the engine did not place, for Rhea's room.
 * Why: The worker can skip one every hour while the page stays open.
 */
import { useQuery } from "@tanstack/react-query";
import { getSkippedOrders } from "@/lib/client";

export const skippedOrdersQueryKey = ["skipped-orders"] as const;

export function useSkippedOrders() {
  return useQuery({ queryKey: skippedOrdersQueryKey, queryFn: () => getSkippedOrders(30), refetchInterval: 60_000 });
}
