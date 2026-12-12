/**
 * What: Loads the facts every employee reports from.
 * Why: The scene and the rooms share one set of cached requests.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { getBacktests, getCarryReport, getDataStatus, getHealth, getLina, getMarketReport, getNews } from "@/lib/client";
import { briefTeam } from "@/lib/team";
import { usePaperAccounts } from "./use-paper-accounts";

const ONE_MINUTE = 60_000;

/** Last good data wins over a failed refresh; null only when nothing loaded. */
function settled<T>(query: UseQueryResult<T>): T | null | undefined {
  return query.data ?? (query.isError ? null : undefined);
}

export function useDataStatus() {
  return useQuery({
    queryKey: ["data-status"],
    queryFn: getDataStatus,
    refetchInterval: ONE_MINUTE,
  });
}

export function useMarketReport() {
  return useQuery({
    queryKey: ["market-report"],
    queryFn: getMarketReport,
    refetchInterval: ONE_MINUTE,
  });
}

export function useCarryReport() {
  return useQuery({ queryKey: ["carry"], queryFn: getCarryReport, refetchInterval: ONE_MINUTE });
}

export function useNews() {
  return useQuery({ queryKey: ["news"], queryFn: getNews, refetchInterval: ONE_MINUTE });
}

/** Lina's rules and records change rarely: a slow refresh is enough. */
export function useLina() {
  return useQuery({ queryKey: ["lina"], queryFn: getLina, refetchInterval: 5 * ONE_MINUTE });
}

export function useBacktests() {
  return useQuery({ queryKey: ["backtests"], queryFn: () => getBacktests(20) });
}

export function useApiOnline(): boolean | undefined {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
    refetchInterval: ONE_MINUTE / 2,
    retry: false,
  });
  // Unlike other facts, an old success says nothing about now.
  return health.isError ? false : health.data?.success;
}

export function useTeamBriefings() {
  const apiOnline = useApiOnline();
  const data = useDataStatus();
  const accounts = usePaperAccounts();
  const backtests = useBacktests();
  const market = useMarketReport();
  const news = useNews();
  const carry = useCarryReport();
  const lina = useLina();

  return briefTeam({
    apiOnline,
    data: settled(data),
    accounts: settled(accounts),
    backtests: settled(backtests),
    market: settled(market),
    news: settled(news),
    carry: settled(carry),
    lina: settled(lina),
    now: Math.max(market.dataUpdatedAt, news.dataUpdatedAt, carry.dataUpdatedAt),
  });
}
