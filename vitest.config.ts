/**
 * What: Workspace-wide Vitest configuration, one project per package.
 * Why: `pnpm test` runs every offline suite in one command for local use and CI.
 * Tests that need a real database or Binance stay as manual `test-*.ts`
 * scripts and are not matched here.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The database client throws at import without DATABASE_URL. Offline worker
// tests stub Prisma delegates, so a placeholder is enough; never a real URL.
const OFFLINE_DATABASE_URL = "postgresql://offline:offline@127.0.0.1:1/offline";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "trading-core",
          include: ["packages/trading-core/tests/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "worker",
          include: ["apps/worker/src/**/*.test.ts"],
          env: { DATABASE_URL: OFFLINE_DATABASE_URL },
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: "api",
          include: ["apps/api/src/**/*.test.ts"],
          env: { DATABASE_URL: OFFLINE_DATABASE_URL, NODE_ENV: "test" },
        },
      },
      {
        resolve: {
          alias: {
            "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)),
          },
        },
        test: {
          name: "web",
          include: ["apps/web/tests/**/*.test.ts"],
        },
      },
    ],
  },
});
