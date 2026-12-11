/**
 * What: Saves and reads every USDT perpetual Binance lists.
 * Why: Forward test 1 trades new contracts and chooses its coins from all of them,
 * so the worker keeps each contract's listing time and Binance's label.
 */
import { prisma } from "../client.js";

export interface SaveFuturesContractInput {
  symbol: string;
  underlyingType: string;
  underlyingSubTypes: string[];
  onboardAt: Date;
  status: string;
}

/**
 * Adds new contracts and refreshes known ones. Returns the symbols seen for the first time;
 * firstSeenAt keeps the first sighting, so a listing seen late is never used before it was known.
 */
export async function saveFuturesContracts(contracts: SaveFuturesContractInput[], seenAt: Date) {
  const known = new Set(
    (await prisma.futuresContract.findMany({ select: { symbol: true } })).map(({ symbol }) => symbol),
  );
  const added = contracts.filter(({ symbol }) => !known.has(symbol));
  await prisma.$transaction([
    prisma.futuresContract.createMany({
      data: added.map((contract) => ({ ...contract, firstSeenAt: seenAt, lastSeenAt: seenAt })),
      skipDuplicates: true,
    }),
    ...contracts
      .filter(({ symbol }) => known.has(symbol))
      .map(({ symbol, ...rest }) =>
        prisma.futuresContract.update({ where: { symbol }, data: { ...rest, lastSeenAt: seenAt } }),
      ),
  ]);
  return added.map(({ symbol }) => symbol);
}

export function findFuturesContracts() {
  return prisma.futuresContract.findMany({ orderBy: { onboardAt: "asc" } });
}
