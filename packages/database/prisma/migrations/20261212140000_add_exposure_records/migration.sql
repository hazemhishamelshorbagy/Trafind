-- CreateTable
CREATE TABLE "mira_snapshots" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "symbol" VARCHAR(20) NOT NULL,
    "dataStart" TIMESTAMPTZ(3) NOT NULL,
    "dataEnd" TIMESTAMPTZ(3) NOT NULL,
    "markets" "MarketType"[],
    "generator" VARCHAR(40) NOT NULL,
    "content" JSONB NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "previousHash" VARCHAR(64),

    CONSTRAINT "mira_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sent_messages" (
    "id" UUID NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "key" VARCHAR(200) NOT NULL,
    "severity" VARCHAR(10) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "text" TEXT NOT NULL,
    "symbols" VARCHAR(20)[],

    CONSTRAINT "sent_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_read_log" (
    "id" BIGSERIAL NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "path" VARCHAR(200) NOT NULL,
    "query" JSONB NOT NULL,
    "symbol" VARCHAR(20),
    "status" INTEGER NOT NULL,

    CONSTRAINT "api_read_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mira_snapshots_symbol_createdAt_idx" ON "mira_snapshots"("symbol", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "sent_messages_sentAt_idx" ON "sent_messages"("sentAt" DESC);

-- CreateIndex
CREATE INDEX "api_read_log_requestedAt_idx" ON "api_read_log"("requestedAt" DESC);


-- Insert-only: the exposure audit must be able to trust that no record was changed or removed.
CREATE FUNCTION "refuse_change_to_insert_only_table"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% is insert-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "mira_snapshots_insert_only" BEFORE UPDATE OR DELETE ON "mira_snapshots"
    FOR EACH ROW EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
CREATE TRIGGER "mira_snapshots_no_truncate" BEFORE TRUNCATE ON "mira_snapshots"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_change_to_insert_only_table"();

CREATE TRIGGER "sent_messages_insert_only" BEFORE UPDATE OR DELETE ON "sent_messages"
    FOR EACH ROW EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
CREATE TRIGGER "sent_messages_no_truncate" BEFORE TRUNCATE ON "sent_messages"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_change_to_insert_only_table"();

CREATE TRIGGER "api_read_log_insert_only" BEFORE UPDATE OR DELETE ON "api_read_log"
    FOR EACH ROW EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
CREATE TRIGGER "api_read_log_no_truncate" BEFORE TRUNCATE ON "api_read_log"
    FOR EACH STATEMENT EXECUTE FUNCTION "refuse_change_to_insert_only_table"();
