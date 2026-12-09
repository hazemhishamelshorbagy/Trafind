/**
 * What: Loads the facts every employee reports from.
 * Why: The scene and the rooms share one set of cached requests.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { getBacktests, getDataStatus, getHealth, getMarketCandles } from "@/lib/client";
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
  const symbol = data.data?.symbols[0];
  const market = useQuery({
    queryKey: ["day-change", symbol],
    enabled: symbol !== undefined,
    refetchInterval: ONE_MINUTE,
    queryFn: async () => {
      const candles = await getMarketCandles({ symbol: symbol!, interval: "1h", limit: 24 });
      if (candles.length < 24) {
        throw new Error("Less than a day of candles");
      }
      const first = candles[0].open;
      return { symbol: symbol!, changePercent: (candles[23].close / first - 1) * 100 };
    },
  });

  return briefTeam({
    apiOnline,
    data: settled(data),
    accounts: settled(accounts),
    backtests: settled(backtests),
    market: data.isError && !data.data ? null : settled(market),
  });
}
