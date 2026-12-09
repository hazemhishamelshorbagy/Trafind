/**
 * What: Tests which candle-download failures are retried.
 * Why: A response can stall after its headers arrive, and that must be retried
 * like a failed connection instead of aborting a long download.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getKlines } from "../binance.client.js";

const PARAMS = { symbol: "SOLUSDT", interval: "1h" } as const;

function stalledResponse() {
  return {
    ok: true,
    json: () => Promise.reject(new DOMException("timed out", "TimeoutError")),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("requests again when the response body stalls", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(stalledResponse())
    .mockResolvedValue({ ok: true, json: async () => [] });
  vi.stubGlobal("fetch", fetchMock);

  const result = expect(getKlines(PARAMS)).resolves.toEqual([]);
  await vi.runAllTimersAsync();
  await result;
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("gives up after three stalled responses", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => stalledResponse());
  vi.stubGlobal("fetch", fetchMock);

  const result = expect(getKlines(PARAMS)).rejects.toThrow("timed out");
  await vi.runAllTimersAsync();
  await result;
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("does not repeat a request Binance rejected", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue({ ok: false, status: 400, statusText: "Bad Request" });
  vi.stubGlobal("fetch", fetchMock);

  const result = expect(getKlines(PARAMS)).rejects.toThrow("400");
  await vi.runAllTimersAsync();
  await result;
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
