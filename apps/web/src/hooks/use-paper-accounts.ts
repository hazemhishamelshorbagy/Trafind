import { getPaperAccounts } from "@/lib/client";
import { useQuery } from "@tanstack/react-query";


export const paperAccountsQueryKey = ["paper-accounts"] as const;

export function usePaperAccounts() {
  return useQuery({
    queryKey: paperAccountsQueryKey,
    queryFn: getPaperAccounts,
    // The worker can trade or lock an account while the page stays open.
    refetchInterval: 60_000,
  });
}