-- CreateEnum
CREATE TYPE "LinaAttemptStatus" AS ENUM ('PENDING', 'COMMITTED', 'RELEASED');

-- CreateEnum
CREATE TYPE "LinaReservationStatus" AS ENUM ('ACTIVE', 'SETTLED', 'RELEASED');

-- CreateEnum
CREATE TYPE "LinaBudgetKind" AS ENUM ('TRIALS', 'EXECUTIONS', 'RUNTIME');

-- CreateTable
CREATE TABLE "lina_campaign_ledgers" (
    "campaign" VARCHAR(80) NOT NULL,
    "trialLimit" DECIMAL(20,6) NOT NULL,
    "executionLimit" DECIMAL(20,6) NOT NULL,
    "runtimeLimit" DECIMAL(20,6) NOT NULL,
    "overdrawn" BOOLEAN NOT NULL DEFAULT false,
    "mirrorLastSeq" INTEGER NOT NULL DEFAULT 0,
    "mirrorLastHash" VARCHAR(64) NOT NULL DEFAULT '',
    "mirrorRegistered" VARCHAR(80)[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lina_campaign_ledgers_pkey" PRIMARY KEY ("campaign")
);

-- CreateTable
CREATE TABLE "lina_leases" (
    "name" VARCHAR(100) NOT NULL,
    "holder" VARCHAR(100) NOT NULL,
    "fence" INTEGER NOT NULL,
    "heartbeatAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lina_leases_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "lina_attempts" (
    "key" VARCHAR(120) NOT NULL,
    "campaign" VARCHAR(80) NOT NULL,
    "hypothesis" VARCHAR(80) NOT NULL,
    "n" INTEGER NOT NULL,
    "status" "LinaAttemptStatus" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lina_attempts_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "lina_reservations" (
    "key" VARCHAR(140) NOT NULL,
    "campaign" VARCHAR(80) NOT NULL,
    "hypothesis" VARCHAR(80) NOT NULL,
    "attempt" VARCHAR(120) NOT NULL,
    "kind" "LinaBudgetKind" NOT NULL,
    "amount" DECIMAL(20,6) NOT NULL,
    "status" "LinaReservationStatus" NOT NULL,
    "settled" DECIMAL(20,6),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lina_reservations_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "lina_attempts_campaign_idx" ON "lina_attempts"("campaign");

-- CreateIndex
CREATE UNIQUE INDEX "lina_attempts_hypothesis_n_key" ON "lina_attempts"("hypothesis", "n");

-- CreateIndex
CREATE INDEX "lina_reservations_campaign_idx" ON "lina_reservations"("campaign");

-- CreateIndex
CREATE INDEX "lina_reservations_hypothesis_kind_idx" ON "lina_reservations"("hypothesis", "kind");


-- Not expressible in Prisma: at most one ACTIVE reservation per hypothesis and kind (Revision 5,
-- section 11). Review every later migration for a drop of this index; research:audit checks it.
CREATE UNIQUE INDEX "lina_reservations_one_active" ON "lina_reservations"("hypothesis", "kind")
    WHERE "status" = 'ACTIVE';

-- Final states stay final, and no ledger row is ever deleted.
CREATE FUNCTION "lina_keep_final_states"() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '% rows are never deleted', TG_TABLE_NAME;
    END IF;
    IF TG_TABLE_NAME = 'lina_reservations' THEN
        IF OLD."status" <> 'ACTIVE' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
            RAISE EXCEPTION 'reservation % is %, which is final', OLD."key", OLD."status";
        END IF;
        IF NEW."key" <> OLD."key" OR NEW."hypothesis" <> OLD."hypothesis" OR NEW."kind" <> OLD."kind"
            OR NEW."amount" <> OLD."amount" OR NEW."attempt" <> OLD."attempt" THEN
            RAISE EXCEPTION 'reservation % may change only its status and settled amount', OLD."key";
        END IF;
    ELSIF TG_TABLE_NAME = 'lina_attempts' THEN
        IF OLD."status" <> 'PENDING' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
            RAISE EXCEPTION 'attempt % is %, which is final', OLD."key", OLD."status";
        END IF;
        IF NEW."key" <> OLD."key" OR NEW."hypothesis" <> OLD."hypothesis" OR NEW."n" <> OLD."n" THEN
            RAISE EXCEPTION 'attempt % may change only its status and reason', OLD."key";
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "lina_reservations_final" BEFORE UPDATE OR DELETE ON "lina_reservations"
    FOR EACH ROW EXECUTE FUNCTION "lina_keep_final_states"();
CREATE TRIGGER "lina_reservations_no_truncate" BEFORE TRUNCATE ON "lina_reservations"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
CREATE TRIGGER "lina_attempts_final" BEFORE UPDATE OR DELETE ON "lina_attempts"
    FOR EACH ROW EXECUTE FUNCTION "lina_keep_final_states"();
CREATE TRIGGER "lina_attempts_no_truncate" BEFORE TRUNCATE ON "lina_attempts"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
