import { getRecentPaperTrades } from "@/lib/client";
import { useQuery } from "@tanstack/react-query";


export const recentPaperTradesQueryKey = ["recent-paper-trades"] as const;

export function useRecentPaperTrades() {
  return useQuery({
    queryKey: recentPaperTradesQueryKey,
    // More than shown, so each trader's room still has 10 after keeping its own market.
    queryFn: () => getRecentPaperTrades(40),
    refetchInterval: 60_000,
  });
}