/**
 * What: Reads forward test 1's portfolios for Felix's room.
 * Why: The worker trades them every hour while the page stays open.
 */
import { useQuery } from "@tanstack/react-query";
import { getForwardTestPortfolios } from "@/lib/client";

export function useForwardTest() {
  return useQuery({ queryKey: ["forward-test"], queryFn: getForwardTestPortfolios, refetchInterval: 60_000 });
}
