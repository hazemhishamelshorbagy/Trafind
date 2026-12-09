-- What: Adds the 15m, 4h, and 1d candle timeframes.
-- Why: Backtests need stored candles for more than 1m, 5m, and 1h.

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CandleInterval" ADD VALUE 'M15';
ALTER TYPE "CandleInterval" ADD VALUE 'H4';
ALTER TYPE "CandleInterval" ADD VALUE 'D1';
