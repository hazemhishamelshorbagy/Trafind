/**
 * What: Reads Quinn's discovery batches and trials for his room.
 * Why: They change only when a batch is synced, so a slow refresh is enough.
 */
import { useQuery } from "@tanstack/react-query";
import { getDiscovery } from "@/lib/client";

export function useDiscovery() {
  return useQuery({ queryKey: ["discovery"], queryFn: getDiscovery, refetchInterval: 5 * 60_000 });
}
