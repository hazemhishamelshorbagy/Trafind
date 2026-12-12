/**
 * What: Exposes the database client's public API.
 * Why: Gives applications one import surface for Prisma and candle repository operations.
 */
export {
  saveMany,
  findLatest,
  findCandleOpenTimes,
  findLatestCandles,
  findCandlesByTimeRange,
  summarizeCandleSeries
} from "./repositories/candle.repository.js";
export {
  saveFundingRates,
  findLatestFundingRate,
  findFundingRatesByTimeRange,
  type SaveFundingRateInput
} from "./repositories/funding-rate.repository.js";
export {
  saveNewsItems,
  findNewsPublishedSince,
  findLatestNewsTime,
  type SaveNewsItemInput
} from "./repositories/news.repository.js";
export {
  saveResearchNotes,
  type SaveResearchNoteInput
} from "./repositories/research-note.repository.js";
export {
  canonicalJson,
  contentHash,
  countExposureRecords,
  type ExposureRecordCount,
  readExposureSources,
  type ExposureSourceRows,
  saveApiRead,
  saveMiraSnapshot,
  saveSentMessage,
  type SaveApiReadInput,
  type SaveMiraSnapshotInput,
  type SaveSentMessageInput
} from "./repositories/exposure-records.repository.js";
export {
  saveResearchBatches,
  findResearchBatches,
  type SaveResearchBatchInput,
  type SaveResearchTrialInput
} from "./repositories/research-discovery.repository.js";
export {
  findLatestFuturesIndexCandle,
  findOpenInterestByTimeRange,
  findRecentOpenInterest,
  saveFuturesIndexCandles,
  saveOpenInterest,
  findFuturesIndexCandleTimes,
  findOpenInterestTimes,
  summarizeFuturesData,
  type SaveFuturesIndexCandleInput,
  type SaveOpenInterestInput
} from "./repositories/futures-data.repository.js";
export {
  saveSymbolRules,
  findSymbolRules,
  type SaveSymbolRulesInput
} from "./repositories/symbol-rules.repository.js";
export {
  saveBacktestRun,
  findBacktestRun,
  findLatestBacktestRuns
} from "./repositories/backtest.repository.js";
export {
  createPaperAccount,
  listPaperAccounts,
  findPaperAccount,
  findPaperAccountsToProcess,
  findActivePaperAccounts,
  setPaperAccountStatus,
  pauseAllPaperTrading,
  setPortfolioStatus,
  listRecentSkippedOrders,
  rearmPaperAccountRisk,
  commitPaperCandle,
  findClosedPositionProfit,
  findPaperEquityAt,
    listRecentPaperTrades
} from "./repositories/paper-trading.repository.js";
export {
  saveFuturesContracts,
  findFuturesContracts,
  type SaveFuturesContractInput
} from "./repositories/futures-contract.repository.js";
export {
  saveFuturesUniverse,
  findLatestFuturesUniverse,
  findFuturesUniverseAt,
  type FuturesUniverseEntry
} from "./repositories/futures-universe.repository.js";
export {
  createPortfolio,
  findPortfoliosToRun,
  findPortfolioAccounts,
  createPortfolioAccount,
  findOpenPortfolioSymbols,
  findPortfolioOrders,
  listPortfoliosWithAccounts,
  type CreatePortfolioInput,
  type CreatePortfolioAccountInput
} from "./repositories/portfolio.repository.js";
export { PaperAccountStatus, PortfolioIdea } from "./generated/prisma/enums.js";
export { prisma } from "./client.js";export {
  createLinaLedger,
  linaActiveIndexExists,
  LinaFenceError,
  linaLedgerChanges,
  readLinaLedger,
  runLinaLedgerTransaction,
  takeLinaLease,
  type LinaAttemptRow,
  type LinaLeaseRow,
  type LinaLedgerChanges,
  type LinaLedgerRow,
  type LinaLedgerSnapshot,
  type LinaReservationRow
} from "./repositories/lina-ledger.repository.js";
