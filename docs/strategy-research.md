# Strategy research

Each study fixes its ideas, settings, and pass rules here **before** its first
run. Results are added below the rules, and the rules are not edited afterwards.

## Study 1: trend following on Futures (rules fixed 2026-12-10)

### Data

- Binance USDⓈ-M Futures: SOL, BTC, ETH, BNB, XRP against USDT.
- **Development period:** 2024-10-14 to 2026-06-10 (604 days, four blocks of 151).
- **Hidden period:** 2026-06-10 to 2026-12-10. It is run once, and only for a
  strategy that passed every development rule.
- Known leak: an earlier check showed the result of another strategy (EMA Trend
  Pullback Long/Short, BTC, 4h) over the last year, which includes the hidden
  period. None of the strategies below has been run on any of this data.

### Strategies

Textbook settings, not searched for. Each trades both directions on 4h and on 1d
candles, which makes six candidates.

| Name | Entry | Exit | Stop |
| --- | --- | --- | --- |
| Breakout 20/10 | Close beyond the high/low of the previous 20 candles | Close beyond the opposite end of the previous 10 | 2 ATR(20) |
| Breakout 55/20 | The same with 55 | The same with 20 | 2 ATR(20) |
| EMA cross 20/100 | EMA 20 crossed EMA 100 on this or the previous candle | EMA 20 is back on the other side | 3 ATR(20) |

### Account and costs

- One 1,000 USDT account per coin, 1x, 1% risk per trade, 3% daily loss limit, and
  the 10% drawdown lock: the same engine and limits as paper trading.
- Normal costs: 0.05% fee (Binance's regular taker rate) and 0.05% slippage per
  fill, plus real funding.
- **Double costs:** 0.10% fee and 0.10% slippage, plus real funding. Every pass rule
  uses these.

### Pass rules for the development period

All of them, at double costs:

1. The five accounts together make a profit.
2. At least 100 closed trades in total.
3. At least 4 of 5 coins make a profit.
4. At least 3 of the 4 blocks make a profit (five accounts together).
5. At most one coin hits the 10% drawdown lock.
6. Both neighbouring settings (all periods about 25% shorter, and 25% longer) also
   make a profit, so the result doesn't hang on one lucky number.

If several pass, the one with the highest profit divided by its largest combined
drawdown goes on. The others are not run on the hidden period.

### Pass rules for the hidden period

At double costs: the five accounts together make a profit, and at least 3 of 5
coins do. A pass leads to 2 to 3 months of paper trading, not to real money.

### Reported, but not used to pass

Normal-cost results, long and short separately, and runs without the drawdown lock
(they show whether the lock or the signal decided the result).

### Development results (2026-12-10)

Double costs, five accounts together. Failed rules are numbered as above.

| Strategy | Return | Largest drawdown | Trades | Coins with profit | Locked | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Breakout 20/10, 4h | −2.1% | 7.0% | 161 | 1 of 5 | 5 | Fails 1, 3, 4, 5, 6 |
| Breakout 55/20, 4h | +0.8% | 5.5% | 108 | 2 of 5 | 5 | Fails 3, 4, 5 |
| **EMA cross 20/100, 4h** | **+11.2%** | **4.2%** | **177** | **5 of 5** | **1** | **Passes** |
| Breakout 20/10, 1d | +4.0% | 4.6% | 88 | 3 of 5 | 0 | Fails 2, 3, 4 |
| Breakout 55/20, 1d | +7.1% | 3.0% | 43 | 4 of 5 | 1 | Fails 2 |
| EMA cross 20/100, 1d | +5.8% | 2.6% | 21 | 5 of 5 | 0 | Fails 2 |

Notes on EMA cross 20/100, 4h, written before the hidden run:

- It made 9.1% at normal costs, less than at double costs. The daily loss limit closed
  two large winners (BNB in September 2025, XRP in November 2024) on different days in
  the two runs. That luck is worth about 3.5 points of the 11.2%.
- 56 of 177 trades made money. Without the best five trades the profit is about zero,
  which is typical of trend following and makes short periods unreliable.
- Its neighbours made 7.8% (15/75) and 8.6% (25/125).
- Entry side, entry price, fees, and funding of every trade were recomputed separately
  and matched.

### Hidden-period result (run once, 2026-12-10)

**EMA cross 20/100, 4h passes:** +9.7% at double costs, largest drawdown 3.5%, 59
trades, 5 of 5 coins in profit, no account locked. Longs made 227 USDT and shorts 257,
on five accounts of 1,000 USDT. All five coins fell in this period, by 4% to 28%.

How far to trust it:

- 16 of 59 trades made money, and the best five made almost all the profit (36 of 483
  USDT remains without them).
- Two of the four parts of the period lost money.
- Resampling the weekly results gives a 90% range of about −1.5% to +23% for these six
  months. About 8% of the resamples made no profit, in each period.
- The five coins move together, so "5 of 5" is weaker than five separate successes. Six
  candidates were tried, which also raises the chance of a lucky winner.
- The hidden period is now used. It can't test this strategy, or a changed version of
  it, again.

**Next gate:** 2 to 3 months of paper trading on 4h candles with unchanged settings.
