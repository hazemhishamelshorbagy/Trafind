import { expect, test } from "vitest";
import { createPaperAccountSchema } from "../schemas/paper-trading.schema.js";

const parse = (input: object) => createPaperAccountSchema.safeParse({ name: "Test", ...input });

test("accounts decide on 1h candles unless a Futures account asks for 4h", () => {
  expect(parse({ marketType: "spot" }).data?.interval).toBe("1h");
  expect(parse({ marketType: "usdm" }).data?.interval).toBe("1h");
  expect(parse({ marketType: "usdm", interval: "4h" }).data?.interval).toBe("4h");
  expect(parse({ marketType: "spot", interval: "4h" }).success).toBe(false);
  expect(parse({ marketType: "usdm", interval: "1d" }).success).toBe(false);
});
