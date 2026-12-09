import { getRecentPaperTrades } from "@/lib/client";
import { useQuery } from "@tanstack/react-query";


export const recentPaperTradesQueryKey = ["recent-paper-trades"] as const;

export function useRecentPaperTrades() {
  return useQuery({
    queryKey: recentPaperTradesQueryKey,
    queryFn: () => getRecentPaperTrades(10),
    refetchInterval: 60_000,
  });
}