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

## Study 2: funding and open interest on Futures (rules fixed 2026-12-10)

Study 1 used prices only. This one asks whether two other facts add something: what
traders pay to hold a side (funding), and how many contracts are open (open interest).

### Data

- The same five Futures markets, plus stored funding rates and hourly open interest.
- **Development period:** 2024-12-21 to 2026-06-10 (536 days, four blocks of 134). It
  starts later than in study 1 because the rankings below need up to 79 days of history.
- **Hidden period:** 2026-06-10 to 2026-12-10, run once, for at most one strategy that
  passed every development rule.
- Known leaks:
  - Study 1 showed how its strategies did in both periods, and that all five coins fell
    in the hidden one. So a hidden pass here is weaker evidence than it was in study 1.
  - Breakout 55/20 on 4h, without the open interest filter, already failed on most of this
    development period. Idea 2 is a second try of it.
  - The spread of funding rates before 2026-06-10 was looked at while writing these
    rules. No strategy below has been run on any of this data.

### What a decision may use

A decision is made at time T, when its candle closes.

- **Funding:** the sum of all rates of the 72 hours before T, without an event at T
  itself. A sum over hours doesn't depend on how often a coin pays.
- **Open interest change:** the change in contracts (not in their dollar value) over 24
  hours, up to the value measured one hour before T, because Binance publishes it with a
  delay.
- **Rank:** the share of the hourly values of the previous 60 days that are below the
  current one; equal values count half. 0.9 means higher than 90% of them.
- If a value is missing, the rank is unknown: no entry, and no exit that needs it. A rank
  needs at least 90% of its 60 days.

### Strategies

Round numbers, not searched for. Each trades both directions on 1h and on 4h candles,
which makes six candidates. The long side is described; the short side mirrors it.

| Name | Long entry | Exit | Stop |
| --- | --- | --- | --- |
| Funding fade | Funding rank at most 0.1 (the crowd is short), and the close crosses above EMA 20 | Funding rank back to 0.5 or more | 3 ATR(20) |
| Open interest breakout | Close above the high of the previous 55 candles, and open interest change rank at least 0.7, for both directions (new money) | Close below the low of the previous 20 | 2 ATR(20) |
| Flush reversal | Open interest change rank at most 0.1, for both directions (positions were closed), price lower than 24 hours ago, close below EMA 50 but above the previous candle's high | Close above EMA 50 | 3 ATR(20) |

### Account and costs

The same as in study 1: one 1,000 USDT account per coin, and every pass rule at double
costs (0.10% fee and 0.10% slippage per fill, plus real funding).

### Pass rules for the development period

Rules 1 to 5 of study 1 stay the same. Rule 6 covers more neighbours, and rule 7 is new,
because twelve candidates have now been tried on nearly the same data.

1. The five accounts together make a profit.
2. At least 100 closed trades in total.
3. At least 4 of 5 coins make a profit.
4. At least 3 of the 4 blocks make a profit (five accounts together).
5. At most one coin hits the 10% drawdown lock.
6. All four neighbours also make a profit: every period 25% shorter, every period 25%
   longer, and the extreme share (0.1, or 0.3 for the breakout) 25% smaller and 25%
   larger. Periods are the EMA, breakout, funding, change, and ranking lengths, rounded;
   ATR stays at 20.
7. At most 10% of 10,000 resamples of the combined weekly results lose money.

If several pass, the one with the highest profit divided by its largest combined drawdown
goes on.

### Pass rules for the hidden period

At double costs: the five accounts together make a profit, and at least 3 of 5 coins do.
A pass leads to separate paper accounts for 2 to 3 months, not to real money. The
accounts of study 1 are not changed either way.

### Reported, but not used to pass

Normal-cost results, long and short separately, runs without the drawdown lock, and how
closely the weekly results follow those of EMA cross 20/100 on 4h.

### Development results (2026-12-10)

**All six fail, so the hidden period was not run.** Double costs, five accounts together.

| Strategy | Return | Largest drawdown | Trades | Coins with profit | Locked | Resamples without profit | Fails |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Funding fade, 1h | −7.8% | 9.5% | 93 | 0 of 5 | 5 | 97% | 1 to 7 |
| Open interest breakout, 1h | −0.4% | 6.2% | 76 | 3 of 5 | 5 | 58% | 1 to 7 |
| Flush reversal, 1h | −7.8% | 8.3% | 317 | 0 of 5 | 4 | 100% | 1, 3 to 7 |
| Funding fade, 4h | −2.9% | 6.6% | 129 | 2 of 5 | 2 | 83% | 1, 3 to 7 |
| Open interest breakout, 4h | −1.8% | 4.8% | 142 | 2 of 5 | 5 | 62% | 1, 3 to 7 |
| Flush reversal, 4h | −0.9% | 1.5% | 90 | 2 of 5 | 0 | 73% | 1 to 4, 6, 7 |

Notes:

- EMA cross 20/100 on 4h made 6.2% over the same days at the same costs.
- Normal costs change one sign only: open interest breakout on 1h makes 1.5%, still with
  all five accounts locked.
- A run without any fee, slippage, or drawdown lock was added afterwards, to see why they
  fail. Funding fade (−6.8% on 1h, −0.1% on 4h) and flush reversal (−1.7% and 0.2%) have
  no edge even then. Open interest breakout makes 17.8% on 1h and 4.7% on 4h, so costs
  eat it: without the lock, the 1h version loses 7.3% at double costs over 527 trades.
- 120 rankings were recomputed in SQL, and the entry rule and entry price of all 1,639
  trades of the runs without the lock were checked by separate code. All matched.

Nothing is registered for accounts, and no setting was changed after seeing a result.
Any variation of these ideas is a new study with its own rules, and needs data that
neither study has used.

## Study 3: EMA cross 20/100 on older history (rules fixed 2026-12-10)

The strategy on the paper accounts passed study 1, but a few trades made most of its
profit, and it was the best of six. This study runs it, unchanged, on years that had no
part in choosing it.

### Data

- The same five Futures markets, **2021-01-01 to 2024-10-14**, where study 1 begins. SOL
  was listed in September 2020, and the strategy needs 500 candles of 4h before it starts.
- Hourly candles and every funding event are downloaded from Binance into a local folder,
  not into the database. The 4h candles are built from the hourly ones, as paper accounts
  do.
- If Binance has no candle for an hour, the previous close is repeated with no volume. A
  missing 8-hour funding event counts as zero. If a coin misses more than 24 hours or 3
  funding events, the study is not run until that is solved.
- Known weaknesses:
  - No strategy of this project has been run on these years. But it is well known that
    2021 rose and 2022 fell strongly, which suits trend following.
  - The five coins were picked because they are large today. That favours long trades,
    mostly in SOL, which rose the most.
  - Today's order rules are used, because old ones are not published.

### Account and costs

- Four blocks: 2021, 2022, 2023, and 2024 until 14 October. Every block starts five new
  accounts of 1,000 USDT, and an open position is closed at its end. Otherwise one 10%
  drawdown lock could end a coin's test years early. That makes 20 accounts.
- Everything else is as in study 1. Every rule uses double costs (0.10% fee and 0.10%
  slippage per fill, plus real funding).

### Rules

1. The 20 accounts together make a profit.
2. At least 4 of 5 coins make a profit over all blocks.
3. At least 3 of the 4 blocks make a profit.
4. Without the best block, the others together still make a profit.
5. At most 5 of the 20 accounts hit the drawdown lock.
6. Both neighbours of study 1 (15/75 and 25/125) make a profit.
7. At most 10% of 10,000 resamples of the combined weekly results lose money.

### What the result means

- **Confirmed:** all seven hold. Paper trading goes on as planned.
- **Rejected:** rule 1 fails. The strategy is not a candidate for real money, whatever
  the paper accounts earn by March 2027.
- **Unclear:** anything else. Paper trading goes on, but passing it is not enough for real
  money without further evidence.

The study is run once. Its result changes no setting of the strategy, and after it these
years can't test EMA cross again. They stay unused for other ideas.

### Reported, but not used to decide

Normal costs, long and short separately, each coin in each block, a run without the
drawdown lock, the share of the best five trades, the result without SOL, and buying and
holding the five coins.

### Result (run once, 2026-12-10): unclear

Rules 1, 2, 4, and 6 hold. Rules 3, 5, and 7 fail. Double costs:

| Block | Return | Largest drawdown | Trades | Accounts locked | Holding the five coins |
| --- | --- | --- | --- | --- | --- |
| 2021 | +8.2% | 5.2% | 100 | 1 | +2,641% |
| 2022 | −0.8% | 6.8% | 127 | 2 | −67% |
| 2023 | +6.2% | 7.4% | 96 | 3 | +255% |
| 2024, until 14 October | −3.8% | 9.3% | 101 | 5 | +34% |

- The 20 accounts of 1,000 USDT made 488 USDT together. That is about 2.6% a year on the
  capital, far less than the +9.7% of the hidden six months in study 1.
- Two of four blocks made a profit (rule 3 needs three), 11 of 20 accounts hit the
  drawdown lock (at most 5), and 24.6% of the resamples made no profit (at most 10%).
- All five coins made a profit over the four blocks: BNB 167, ETH 119, SOL 103, BTC 68, XRP
  31. Without SOL, 386 USDT remain.
- 104 of 424 trades made money. The best five made 736 USDT, more than the whole profit.
- Longs made 732 USDT and shorts lost 243, although 2022 fell by two thirds. In study 1's
  hidden period shorts made more than longs, so neither side is reliable.
- The neighbours made 504 USDT (15/75) and 45 USDT (25/125).
- Normal costs: 819 USDT, with the same two losing or flat years (2022 +9, 2024 −165).
  Without the drawdown lock: 903 USDT.
- The holding column shows how much the choice of today's large coins flatters these years.
  Its 2021 figure comes mostly from SOL and BNB.
- Entry rule, prices, exits by the strategy, fees, and funding of all 424 trades were
  recomputed by separate code and matched. In the month that the download shares with the
  database, every hourly candle and funding rate was equal.

**What follows:** the strategy isn't rejected, but its edge is small and unsteady, and
study 1 probably showed it at a good time. Paper trading goes on unchanged. Passing it is
not enough for real money without further evidence.

## Study 4: long-only trend ensemble on 20 other coins (rules fixed 2026-12-10)

The trend rules of [Catching Crypto Trends](https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf)
(Zarattini, Pagani, Barbon, 2025), with the paper's settings, on months that the
paper has not seen and coins that this project has not tested. Why it may earn: people react
slowly and follow each other, so strong moves can continue.

### Data

- Binance Spot daily candles (UTC) against USDT, from each coin's first day on Binance.
- **Test period: 2025-03-20 to 2026-12-10** (630 days, five blocks of 126). The paper's data
  ends on 2025-03-19. The last candle used is 2026-12-09.
- **Coins:** the 20 with the highest median daily volume in USDT from 2025-02-18 to
  2025-03-19. Left out: our five coins, stablecoins, wrapped tokens, currencies, coins with
  fewer than 365 days on Binance, and coins not trading on 2025-03-19. Pairs that Binance has
  stopped since then were ranked too. Only candles before 2025-03-20 were requested.

| Coin | Volume, million USDT | Coin | Volume | Coin | Volume | Coin | Volume |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DOGE | 211.7 | TRX | 114.8 | RUNE | 59.6 | OM | 36.5 |
| SUI | 187.9 | LINK | 82.2 | AAVE | 50.2 | DOT | 34.6 |
| PEPE | 183.4 | HBAR | 71.6 | NEAR | 44.7 | SEI | 32.4 |
| ADA | 146.9 | WIF | 65.8 | APT | 43.2 | UNI | 29.0 |
| LTC | 117.2 | AVAX | 62.2 | WLD | 36.9 | CAKE | 29.0 |

- The list is final. If a pair stops trading, its position is sold at the last close at
  the run's costs, and the money stays in cash. Holding is treated the same way.
- A missing day repeats the previous close with no volume. If a coin misses more than 3 days
  while it is listed, the study waits until that is solved.
- Known weaknesses:
  - These coins move with our five, whose results from this period we have seen. The
    general market direction of these months is therefore not new to us.
  - Daily breakouts (20/10 and 55/20) already failed study 1 on our five coins.
  - 21 months is short. Even a good strategy can fail here by bad luck.
  - Small accounts can't follow it exactly. With a 5 USDT minimum order and 100% volatility,
    one window's step needs about 180 USDT per coin, or 3,600 USDT for 20 coins.

### Strategy

For every coin and each window of **5, 10, 20, 30, 60, 90, 150, 250, and 360 days**, after
the daily close:

1. **In:** the close is the highest of the last n closes, today included.
2. **Stop:** on the day of entry, the middle between the highest and lowest of the last n
   closes. For each later day, the higher of the previous stop and the previous day's
   middle. It never falls.
3. **Out:** the close is at or below the stop. If 1 and 3 are both true, 1 wins, as in the
   paper's formula.
4. A window with fewer than n closes is out. Windows start flat on the coin's first day, so
   some may already be in when the test starts.

**Target position** = (windows that are in / 9) × the smaller of 100% and 25% / volatility.
Volatility is the standard deviation of the last 90 daily returns × √365.

The account moves to its target at the next day's open when any window goes in or out.
Otherwise it does so only when the position differs from the target by more than 20% of the
target.

### Differences from the paper

| Paper | Here | Why |
| --- | --- | --- |
| Trades at the close that gives the signal | Next day's open | No lookahead |
| Up to 200% of the capital | Up to 100% | Spot has no leverage |
| New top 20 every month | One fixed list | Simple, and chosen before the test |
| Capital shared out again every month | Each coin keeps its own account | One engine account per coin |
| 0.10% cost | Double costs, below | Our standard |

### Account and costs

- One Spot account of 1,000 USDT per coin, long only. Idle cash earns nothing.
- Normal costs: 0.10% fee and 0.05% slippage per fill. **Double costs:** 0.20% and 0.10%.
  Every pass rule uses double costs.
- Binance's current order rules apply. A change below the minimum order is skipped, but an
  exit is never blocked.
- The 3% daily loss limit and the 10% drawdown lock are off, because the paper controls risk
  by position size. Rule 5 limits the drawdown instead.
- There is no stop inside the day. A coin that collapses is sold only after the daily close.

### Before the run

1. The engine today opens and closes whole positions, sized by the distance to a stop. Target
   positions are added to `processPaperCandle`, not to the backtest. Existing strategies must
   give exactly the same results as before.
2. **Check against the paper**, only on candles before 2025-03-20, with 0.10% cost and no
   slippage. Six coins were listed on Binance within about a month of the paper's start. Its Sharpe
   ratios are AAVE 0.43, AVAX 1.49, DOT 0.60, NEAR 1.02, PEPE 1.48, and UNI 0.33. Ours
   (average daily return / standard deviation × √365) may differ by 0.25 on average, ignoring
   the sign. If they differ more, the cause must be found before the test. Only errors
   in the code may be corrected, never a setting.
3. Downloading the test period checks only gaps. No strategy is run on it.

### Pass rules

All at double costs:

1. The 20 accounts together make a profit.
2. At least 12 of 20 coins make a profit.
3. At least 3 of 5 blocks make a profit.
4. Without the two best coins, the others together still make a profit.
5. The largest combined drawdown is at most 15%, measured at daily closes.
6. Both neighbours make a profit: windows about 25% shorter (4, 8, 15, 23, 45, 68, 113, 188,
   270) and 25% longer (6, 13, 25, 38, 75, 113, 188, 313, 450).
7. At most 10% of 10,000 resamples of the combined weekly results make no profit.
8. The Sharpe ratio is higher than that of buying the same 20 coins in equal amounts on
   2025-03-20 and holding them, at the same costs.

### What the result means

- **Passed:** all eight hold. The next step is paper trading, after a protective stop inside the
  day and account limits have been added and tested. It does not lead to real money directly.
- **Rejected:** rule 1 or rule 8 fails. The idea is marked as failed.
- **Unclear:** anything else. It is not traded, and a new test needs new data.

The study is run once, and no setting is changed afterwards. If an error in the code is found
later, both results are reported.

### Reported, but not used to decide

Normal costs, each coin and block, the number of fills and total costs, the average share of
money invested, a run with the 3% and 10% limits, each window alone, holding BTC, and 4% a
year on cash.

### Check against the paper (2026-12-10, before the run)

| | AAVE | AVAX | DOT | NEAR | PEPE | UNI |
| --- | --- | --- | --- | --- | --- | --- |
| Paper | 0.43 | 1.49 | 0.60 | 1.02 | 1.48 | 0.33 |
| Ours | 0.39 | 1.55 | 0.60 | 1.12 | 1.50 | 0.41 |

The average difference is 0.05 (at most 0.25 allowed), so the code follows the paper's rules.

### Result (run once, 2026-12-10): rejected

Rules 5 and 8 hold. Rules 1, 2, 3, 4, 6, and 7 fail. Double costs:

| | Return | Sharpe | Largest drawdown |
| --- | --- | --- | --- |
| Trend ensemble | −2.7% | −0.27 | 8.9% |
| Trend ensemble, normal costs | −1.5% | −0.14 | 8.2% |
| Holding the 20 coins | −62.2% | −0.46 | 74.2% |
| Holding BTC | −42.3% | −0.49 | 65.4% |

- The 20 accounts of 1,000 USDT lost 533 USDT together. Fees and slippage were 461 USDT, so
  about 72 USDT were lost even before costs.
- 7 of 20 coins made a profit (12 needed). NEAR made 180 USDT, and APT lost 173.
- 2 of 5 blocks made a profit: +245, −694, −509, −257, and +682 USDT. Holding returned +25.5%,
  −42.5%, −38.9%, −7.5%, and −7.5% in them.
- The neighbours lost 599 USDT (shorter) and 296 USDT (longer). 66.6% of the resamples made no
  profit.
- On average 6.6% of the money was invested. The small loss in a falling market comes mostly
  from staying in cash. Cash at 4% a year would have made 7.0%.
- With the 3% and 10% limits: −1.8%, and 16 of 20 accounts locked.
- Of the nine windows alone, only 20 days (+2.1%) and 30 days (+1.8%) made a profit. Choosing
  them now would be hindsight.
- OM fell by 99% and was delisted in March 2026. The account lost 90 of 1,000 USDT.
- Separate code without the trading engine gave the same profit for every coin and block, the
  same 3,313 fills, and the same drawdown.

**What follows:** the idea is marked as failed and is not traded. It protected capital far better
than holding, but it did not earn anything. This period can't test it again. The result does not
prove that trend following never works, because these months were mostly a falling market.

## Study 5: does funding pay for a two-sided position? (rules fixed 2026-12-10)

A calculation before any building. The idea is to buy a coin on Spot and sell the same amount
on Futures. The price then hardly matters, and the short side receives funding whenever the
rate is positive. The trading engine can hold only one side, so this first asks whether the
funding was high enough to be worth a second one.

### Data

- Every stored funding event of SOL, BTC, ETH, BNB, and XRP.
- **Deciding period: 2024-12-10 to 2026-12-10**, split into two years. Older funding, from
  2021-01-01, is only reported, because research shows that the reward shrank after 2021.
- If a coin misses more than 3 of the 00:00, 08:00, and 16:00 UTC events, the calculation waits.
- Known leak: study 2 used funding as a signal on these coins. How much a two-sided position
  would have earned was not calculated.

### Calculation

- Money: for a position of 100 USDT, 100 buys the coin and 100 is the margin of a 1x short, so
  the **capital is twice the position**. Each coin gets a fifth of the capital.
- Income: the sum of the funding rates while the position is open, on a constant position.
- Costs, as elsewhere: 0.10% fee on Spot, 0.05% on Futures, and 0.05% slippage per fill. Opening
  both sides costs 0.25% of the position, and closing them another 0.25%.
- Cash that is not in a position earns 4% a year. Nothing is compounded.
- **A, always open:** opened on the first day and closed on the last.
- **B, only when it pays:** after a funding event, the rates of the last 7 days are added and
  scaled to a year. It opens at 15% or more and closes below 5%. It earns from the next event
  on. The settings are round numbers around the 8% a year that a position needs to match cash.
  They were not searched for. Each year starts without a position, and an open one is closed at
  its end.
- **C, perfect hindsight:** the best possible times to open and close, at the same costs. No
  real strategy can reach it. It shows the ceiling.

This flatters the idea. It leaves out price differences between the two sides, keeping them
equal, moving margin after a sharp rise, and liquidation.

### When the idea goes on

A or B must reach all of these by itself, at normal costs:

1. At least **6% a year** on the capital over the two years: cash plus 2 points for the extra risk.
2. At least 4% in each of the two years.
3. At least 3 of 5 coins above 4% a year.

If neither does, the idea is closed and no second side is built. If one does, a full test with
prices, double costs, and its own rules comes next. It is not a pass for trading.

### Reported, but not used to decide

Double costs, each coin and year, the older years, the share of time that B is open, idle cash
without interest, C, and a capital of 1.5 times the position (a 2x short, which the project
does not allow today).

### Result (run once, 2026-12-10): closed

Neither A nor B meets any of the three rules. Yearly return on the capital, normal costs:

| | Two years | 2024-12 to 2025-12 | 2025-12 to 2026-12 |
| --- | --- | --- | --- |
| Needed | 6.0% | 4.0% | 4.0% |
| A, always open | 1.0% | 1.2% | 0.8% |
| B, only when it pays | 3.9% | 3.8% | 4.0% |
| C, perfect hindsight | 4.0% | 4.0% | 4.0% |
| Only cash | 4.0% | 4.0% | 4.0% |

- **Even perfect hindsight never opens a position.** In the best stretch of any coin (ETH), funding
  was 0.24% of the position above the interest on cash. Opening and closing costs 0.50%.
- B was open 5.2% of the time. It opened once per coin, all in the first year, and lost a
  little each time. Its return is almost entirely interest on cash: without interest, 0.1%.
- A per coin: BTC 2.1%, ETH 1.8%, XRP 1.0%, BNB 0.0%, SOL 0.0%. Funding was negative in 41% of
  SOL's events and 36% of XRP's.
- Double costs: A 0.8%, B 3.8%. Capital of 1.5 times the position: A 1.3%, B 3.9%.
- Older years, A and B: 2021 16.4% and 17.4%, 2022 −4.8% and 4.0%, 2023 1.5% and 4.4%, 2024 until 10
  December 4.8% and 5.9%. The reward was real in 2021 and has mostly gone, as the papers say.
- Separate code gave the same returns for A and B. 180 stored rates per coin were
  compared with Binance again and were equal.

**What follows:** no second side is built. The calculation left out everything that would make the
result worse, so a full test could not save the idea on these coins. It says nothing about
smaller coins, or about years with funding like 2021.

## Study 6: five strategies, long and short term (rules fixed 2026-12-10)

Five strategies that the project's owner specified. They are tested as written. Where the text
leaves a number open, contradicts itself, or asks for something the engine does not do, the choice
below was made before any run.

### Data

- **Long term: 2021-01-01 to 2024-12-10.** Four blocks: 2021, 2022, 2023, and 2024 until 10
  December.
- **Short term: 2024-12-10 to 2026-12-10.** Four blocks of about half a year, starting on 10
  December 2024, 10 June 2025, 10 December 2025, and 10 June 2026.
- Every block starts with new accounts, and open positions are closed at its end.
- SOL, BTC, ETH, BNB, and XRP against USDT, on Spot and on Futures. The history is 15-minute candles
  from 2020-09-15 in a local folder. The 1h, 4h, and 1d candles are built from them.
- A missing candle repeats the previous close with no volume, and a missing 8-hour funding event
  counts as zero. If a coin misses more than 48 hours or 3 funding events, the study waits.
- Strategy 3 has its own coins, the **ten Futures contracts with the highest median daily volume**
  in the 30 days before each period, among all USDT contracts that Binance has archived, including
  those stopped since then. They needed 60 days of history. Only candles before each period were read.
  - Long term: BTC, ETH, XRP, LTC, LINK, BCH, YFI, SUSHI, ADA, XLM.
  - Short term: BTC, ETH, DOGE, XRP, SOL, 1000PEPE, SUI, ADA, BNB, WIF.
- Known weaknesses:
  - None of these strategies has been run on any of this data. But studies 1 to 5 used most of it,
    so the direction of the market in each year is known, and so is that EMA cross 20/100 earned
    little from 2021 to 2024. Strategy 1 is close to it.
  - The five coins were picked because they are large today, which favours long trades.
  - With 29 candidates, some will look good by luck. Rule 6 is stricter than before for that reason.

### Market regime

One definition, shared by strategies 1, 2, and 4. Its settings are not changed after the results.

- **Trending:** ADX(14) is at least **25**. It is `TRENDING_UP` if EMA 50 of the longer candles is
  higher than **5** of those candles ago, and `TRENDING_DOWN` if it is lower.
- **Ranging:** ADX(14) is below 25.
- Strategies 1 and 2 take ADX from their own candles and the slope from the last closed 4h candle.
- Strategy 4 asks for the trend of the higher timeframe, so both come from the longer candles: 4h for
  15m and 1h, and 1d for 4h.
- **Check, reported before the strategies:** over the next 20 candles, is the move straighter (net
  move divided by the sum of all moves) after trending than after ranging candles, and does the price
  go on in the labelled direction? A classifier that fails is not tuned.

### Strategies

Signals use closed candles and are filled at the next open. Short entries mirror long ones and exist on
Futures only. ATR is ATR(14). Stops are placed from the close that gives the signal.

| | Long entry | Exit | Stop | Candles |
| --- | --- | --- | --- | --- |
| **1. Regime trend** | `TRENDING_UP`. EMA 25 crossed above EMA 100 on the previous candle and is still above. RSI(14) above 55 and higher than 3 candles ago. ATR above half the median of its last 20 values | EMA 25 below EMA 100 | 1.75 ATR | 15m, 1h, 4h |
| **2. Band fade** | `RANGING`. The previous close was more than 2.5 deviations below the 20-candle average, and this close is above the lower band (2 deviations). MACD histogram (12, 26, 9) rose on both of the last 2 candles. The middle band is at most 2.5 ATR away. At least 5 candles since the last exit | Close at or above the middle band after at least 2 candles, or 20 candles | 1 ATR. Also out when a close is below the lower band and more than 0.5 ATR below the low of the signal candle | 15m, 1h, 4h |
| **3. Relative momentum** | Among the best 2 of 10 coins by the return of 20 candles; short the worst 2 | No longer in that group | None, see below | 4h, Futures |
| **4. Squeeze breakout** | Longer trend `TRENDING_UP`. On the previous candle fewer than 20% of the last 100 bandwidths were lower. This close is above the upper band (20, 2) | More than 80% of the last 100 bandwidths are lower, or the longer trend is the opposite one | 1.5 ATR | 15m, 1h, 4h |
| **5. RSI(2) pullback** | RSI(2) below 5 and close above the average of 200 closes. Long only, on Spot | RSI(2) above 70, or 5 candles | 2 ATR, or none | 1h, 4h |

What had to be decided:

| In the text | Here | Why |
| --- | --- | --- |
| 1: EMA 25 crosses on this candle, and was already above on the previous one | The cross was on the previous candle | Both can't be true at once. The explanation asks for one candle of confirmation |
| 2: the histogram rises for 2 candles | As written, and a second version (**2b**) where only the last candle must rise | The first of the two candles is the one that closed far outside the band, when momentum usually still falls. The written rule may leave almost no trades |
| 2: target at the middle band | Out at the next open after a close beyond it | The engine has no limit orders |
| 3: no stop for a position | An emergency stop 10 ATR away. The account risks 10% at that stop, so one ATR is 1%, as asked | The engine opens nothing without a stop |
| 3: portfolio loss limit of 15% | When all accounts together are 15% below their peak at an hourly close, everything is sold at the next 4h decision, until the next block | As asked |
| 5: no stop in the base version, optionally 2 ATR | Both are candidates: **5** with 2 ATR, and **5b** with an emergency stop 10 ATR away at 5% risk, which gives nearly the same position size | As above |

### Account and costs

- One 1,000 USDT account per coin and block, 1x, and 1% risk per trade. The 3% daily loss limit and the
  10% drawdown lock are on, except for strategy 3, which has its own limit, and 5b, whose daily limit
  would act as a stop: its daily limit is off.
- Normal costs per fill: 0.05% slippage, and a fee of 0.10% on Spot or 0.05% on Futures, plus real
  funding. **Double costs** double the fee and the slippage. Pass rules use double costs.
- Futures accounts on 4h candles are checked every hour, as paper accounts are. Others are checked on
  their own candles.

The candidates are 1, 2, 2b, and 4 on two markets and three timeframes (24), 5 and 5b on two timeframes
(4), and 3. That makes **29**.

### Pass rules

Long term, all of them:

1. All accounts together make a profit.
2. At least 100 closed trades.
3. At least 4 of 5 coins make a profit (not for strategy 3).
4. At least 3 of 4 blocks make a profit.
5. Every neighbour makes a profit: all periods 25% shorter and 25% longer, and, with the original
   periods, an ADX limit of 20 and 30. Periods are EMA, RSI(14), bands, MACD, rank, the 200-candle
   average, and the 20-candle return. For strategy 5, an entry level of 4 and 6 replaces the ADX limit.
   Neighbours are run only for candidates that meet rule 1.
6. At most **1%** of 10,000 resamples of the combined weekly results make no profit.
7. The daily Sharpe ratio is higher than that of holding the same coins in equal amounts.

Short term, all of them:

8. All accounts together make a profit.
9. At least 3 of 5 coins make a profit (not for strategy 3).
10. At most 20% of the resamples make no profit.

### What the result means

- **Passed:** all ten hold. The next step is paper trading, never real money directly.
- **Rejected:** it loses money at double costs over the long or the short term.
- **Unclear:** anything else. It is not traded.

Both periods are run once for every candidate, and no setting is changed afterwards. If an error in
the code is found later, both results are reported.

### Reported, but not used to decide

Normal costs. Runs without any cost and without account limits, which show whether the signal has an
edge at all. Win rate, average win against average loss, and time in a trade, next to what the text
expects. Long and short separately. Each block. The correlation of the returns of strategies 1 and 2.

### Result (run once, 2026-12-10): rejected

**All 29 candidates are rejected.** Each lost money at double costs over the long or the short term,
and most lost in both. Profit is the sum of the blocks' results, as a share of one block's capital.
Entries and exits are next to the trades; `five-strategies-study.ts report` prints all of it.

| Candidate | Long term, double | Short term, double | Trades long | Without any cost, long / short |
| --- | --- | --- | --- | --- |
| 1 Spot 15m | 4.5% | −15.6% | 259 | 29.3% / −3.3% |
| 1 Spot 1h | −2.5% | −1.2% | 80 | 3.2% / 1.3% |
| 1 Spot 4h | 8.6% | −3.4% | 65 | 27.4% / −3.0% |
| 1 Futures 15m | 4.4% | −17.7% | 274 | 27.8% / 1.0% |
| 1 Futures 1h | −13.5% | 3.9% | 178 | −6.0% / 10.3% |
| 1 Futures 4h | 6.3% | −2.0% | 139 | 26.3% / −0.7% |
| 2, all six | no trade | no trade | 0 | no trade |
| 2b Spot 15m / 1h / 4h | −39.3% / −21.8% / −2.2% | −38.6% / −11.8% / −4.3% | 413 / 233 / 37 | −3.4% / −4.5% / −0.3% long |
| 2b Futures 15m / 1h / 4h | −39.2% / −27.7% / −2.9% | −38.4% / −19.5% / −4.5% | 493 / 439 / 82 | 1.9% / −4.3% / −0.3% long |
| 3 Futures 4h | −57.6% | −52.7% | 4,571 | 17.7% / 1.1% |
| 4 Spot 15m / 1h / 4h | −37.6% / −14.0% / 1.7% | −38.0% / −4.7% / −3.1% | 452 / 383 / 119 | −23.5% / 10.1% / 6.1% long |
| 4 Futures 15m / 1h / 4h | −32.5% / −12.6% / 3.3% | −33.7% / −15.1% / −3.7% | 475 / 534 / 212 | −31.2% / 14.3% / 8.4% long |
| 5 Spot 1h / 4h | −34.6% / −9.8% | −36.9% / −9.6% | 1,118 / 509 | 8.5% / 2.8% long |
| 5b Spot 1h / 4h | −32.5% / −10.5% | −37.8% / −11.7% | 941 / 473 | 9.9% / 2.8% long |

- **The market regime failed its check, before any strategy ran.** Over the next 20 candles, moves
  after `TRENDING` were not straighter than after `RANGING`; they were slightly less straight on most
  timeframes (1h, long term: 0.216 up, 0.223 down, 0.232 ranging). In the long term the price rose more
  after `TRENDING_UP` than after the others, but it rose after `TRENDING_DOWN` too. Its settings were
  not changed.
- **Strategy 2 can never trade as written.** In about 33,000 candles that closed more than 2.5
  deviations from the average, the MACD histogram never rose on that same candle, so it never rose two
  candles in a row when the next one came back inside. 2b, which needs only the last candle, traded.
- **Costs decide almost everything.** Without costs or account limits, 1 (long term), 3 (long term), 4
  on 1h, and 5 on 1h earned money. With normal costs they did not, except 1 on 4h and 4 on 4h, which
  were small and lost in the short term.
- **Win rates were below what the text expects**, at normal costs:
  - Strategy 1: 15% to 20%, against 35% to 45%. The average win was 3 to 8 times the average loss.
  - Strategy 2b: 32% to 46%, against 60% to 70%.
  - Strategy 4: 25% to 33%, against 40% to 50%.
  - Strategy 5: 54% to 60%, against 65% to 75%. Its average win was about half its average loss, the
    opposite of what the text expects. The emergency stop (5b) made no real difference.
- Strategy 3 reached its 15% portfolio limit in every long-term block and three of four short-term
  ones. It changed coins very often (about 19 hours a trade), and each change paid costs twice.
  Sharpe: −3.88 long term, −6.37 short term. Holding the ten coins: 0.77 and −0.65.
- The 15m versions hit the account's 10% drawdown lock in most blocks.
- The neighbours of the four long-term winners were mixed: 1 Spot 4h and 1 Futures 4h stayed
  profitable, 1 on 15m and 4 on 4h did not.
- Correlation of the hourly returns of 1 and 2b: −0.02 on 1h, −0.02 to −0.03 on 4h, 0.00 on 15m. They
  would spread risk, but neither earns.
- Separate code confirmed all 4,977 entries it checked (9 candidates) and all 7,712 choices of
  strategy 3. The downloaded candles equal the database's in 67,102 of 67,104 compared.

**What follows:** none of the five goes to paper trading. Strategy 1 on 4h, the closest, earned 6% to
9% in four years and lost in the last two; it is close to EMA cross 20/100, which paper accounts already
run. Fixing the classifier or the impossible rule now would be tuning on seen results: a new idea
needs a new study with new rules.

## Study 7: hold the strongest coins of the week (rules fixed 2026-12-10)

Idea 3 of the research notes: every week, hold the few Spot coins that rose most in the last three
weeks, only while they are rising themselves. Why it may earn: attention moves slowly from coin to
coin (Liu, Tsyvinski and Wu, 2019, found three-week momentum in coins). Study 6 showed that costs decide,
and its coin ranking traded every 19 hours. This one decides once a week on daily candles.

### Data

- Binance Spot daily candles (UTC) against USDT, from the public archive.
- **Long term: 2021-01-01 to 2024-12-10**, four blocks: 2021, 2022, 2023, 2024 until 10 December.
- **Short term: 2024-12-10 to 2026-12-10**, four half-year blocks starting 10 December 2024, 10 June
  2025, 10 December 2025, and 10 June 2026.
- **Coins, chosen again before each block:** the 20 USDT pairs with the highest median daily
  volume in the 30 days before the block, among every pair in the archive, including those stopped since.
  Each needed 90 days of history. Left out: coins tied to a currency or to gold, wrapped coins, and
  leveraged tokens. Only candles before the block were read. The lists are in the table below.

| Block | The 20 coins, by volume |
| --- | --- |
| 2021-01-01 | BTC, ETH, XRP, LTC, BCH, LINK, ADA, BNB, XLM, YFI, EOS, SUSHI, DOT, TRX, VET, UNI, ZIL, THETA, ETC, EGLD |
| 2022-01-01 | BTC, ETH, LUNA, BNB, MATIC, SAND, SOL, SHIB, GALA, AVAX, XRP, DOT, ADA, MANA, DOGE, FTM, NEAR, TRX, FIL, LINK |
| 2023-01-01 | BTC, ETH, XRP, DOGE, BNB, LTC, MATIC, SOL, LINK, ADA, TWT, TRX, CHZ, SHIB, APE, MASK, DOT, FTM, OP, ATOM |
| 2024-01-01 | BTC, ETH, SOL, XRP, AVAX, BNB, ADA, DOGE, OP, MATIC, ARB, LINK, INJ, DOT, NEAR, RUNE, SEI, LUNC, DYDX, SHIB |
| 2024-12-10 | BTC, ETH, DOGE, XRP, SOL, PEPE, BNB, ADA, SUI, SHIB, WIF, WLD, XLM, AVAX, HBAR, BONK, ARB, FLOKI, NEAR, TRX |
| 2025-06-10 | BTC, ETH, SOL, PEPE, XRP, DOGE, SUI, BNB, TRUMP, TRX, ENA, WIF, ADA, NEIRO, AVAX, UNI, AAVE, LINK, PNUT, LTC |
| 2025-12-10 | BTC, ETH, SOL, ZEC, XRP, BNB, DOGE, SUI, TRX, LINK, ADA, AVAX, STRK, ENA, LTC, TAO, PEPE, UNI, BCH, PUMP |
| 2026-06-10 | BTC, ETH, SOL, ZEC, XRP, BNB, NEAR, DOGE, SUI, TRX, WLD, TON, ADA, TAO, LINK, ONDO, PEPE, AVAX, INJ, LTC |

- A pair that stops trading during a block is sold at its last close, and its money stays in cash.
- A missing day repeats the previous close with no volume. A pair ends at its first gap of more than
  3 days, and is sold at the last close before it. Binance gave the symbol LUNAUSDT to a new coin two
  weeks after the old LUNA stopped in May 2022, so candles after such a gap are another coin. This was
  added after the download showed it, before any run. If a pair misses more than 3 days in total before
  that, the study waits.
- Known weaknesses:
  - Studies 4 and 6 used many of these months, and study 6 ranked coins on 4h candles. The direction of
    the market in every block is known.
  - The idea comes from a paper whose data ended in 2018. Momentum has had severe crashes since.
  - Order minimums are not applied. The smallest position, a quarter of 1,000 USDT times the volatility
    scale, stays above Binance's 5 USDT minimum.

### Strategy

- **When:** at each Sunday's daily close (UTC). Orders fill at Monday's open. The first decision is the
  first Sunday of the block, and everything is sold at the block's end.
- **Score:** the return of the last 21 days, `close / close 21 days earlier − 1`.
- **Hold** the 4 coins with the highest score among the block's 20, but only those with a score above
  zero. An empty place stays in cash. Ties go to the alphabetical order.
- **Candidate A, equal shares:** each held coin gets a quarter of the money.
- **Candidate B, calmer in wild weeks:** each held coin gets a quarter times
  `min(1, 80% / its volatility)`. Volatility is the standard deviation of the last 30 daily log returns,
  times √365.
- A coin that stays among the 4 is resized only if its share is more than 25% away from its target.
  Coins that enter or leave are always traded.
- **How it is run:** each coin has its own engine account of 1,000 USDT and holds its share of that
  account. The portfolio is 1,000 USDT plus the profits of all the accounts. This keeps every fill in
  `processPaperCandle`. It differs from one shared account only in that a position's size follows the
  growth of its own account, not of the whole portfolio.
- Costs per fill: 0.05% slippage and 0.10% fee (normal); double costs double both. Pass rules use
  double costs. No daily loss limit or drawdown lock, because there is no stop to size against.

The candidates are **A and B: 2**.

### Pass rules

Long term, all of them, at double costs:

1. The portfolio makes a profit.
2. Its daily Sharpe ratio is higher than that of holding the same 20 coins in equal amounts.
3. Its worst block's drawdown is smaller than holding's.
4. It beats holding in at least 3 of 4 blocks.
5. It still makes a profit without the coin that earned the most.
6. Every neighbour makes a profit: 14 and 28 days of score, 3 and 5 coins held, and for B a
   volatility target of 60% and 100%.
7. At most 5% of 10,000 resamples of the weekly results make no profit.
8. At least 100 purchases.

Short term, all of them:

9. The portfolio makes a profit.
10. Its daily Sharpe ratio is higher than holding's.
11. At most 20% of the resamples make no profit.

**Passed:** all eleven; the next step is a paper account, never real money directly. **Rejected:** a loss
at double costs over the long or the short term. **Unclear:** anything else.

Both periods are run once, and nothing is changed afterwards.

### Reported, but not used to decide

Normal costs, no costs, the share of money invested, purchases per week, holding Bitcoin alone, each
block, each coin's profit, and whether the worst weeks came when the market turned up after a fall,
which is how momentum usually crashes.

### Result (run once, 2026-12-10): rejected

**Both candidates are rejected.** They made large profits over the long term and lost over the short
term, at every cost. Profit is the sum of the blocks' results.

| | Long term, double | Short term, double | Short term, no costs | Long-term Sharpe | Worst drawdown, long |
| --- | --- | --- | --- | --- | --- |
| A, equal shares | 317.7% | −52.0% | −30.1% | 0.65 | 82.5% |
| B, calmer | 228.1% | −24.4% | −5.9% | 0.72 | 65.9% |
| Holding the 20 coins | 375.7% | −117.2% | | 0.72 | 78.5% |

- Blocks, A at double costs: 2021 238.0%, 2022 −79.8%, 2023 86.3%, 2024 73.2%; then −49.2%, 18.3%,
  −33.4%, 12.2%. Holding: 277.6%, −77.6%, 113.9%, 61.8%; then −36.0%, −25.2%, −45.6%, −10.4%.
- A fails rules 2, 3, 4, 9 and 11. B fails 4, 9 and 11: it matched holding's Sharpe (0.72) with a
  smaller drawdown, but beat holding in only 2 of 4 long-term blocks and lost in the short term.
- Every neighbour made money over the long term (A 275% to 330%, B 181% to 256%), so the long-term
  result does not hang on one setting. It hangs on the market: the strategy holds 3 coins on average,
  so it rises and falls with them.
- Costs were small here: 306 purchases in four years, and normal costs took about 25 points of 342%.
  Unlike study 6, the signal lost before costs over the short term.
- The worst weeks were falls of the whole market after a rise (FTX in November 2022: −40%, Bitcoin
  −19%), not the sharp rebounds after a fall that usually hurt momentum.
- **Separate code** simulated one shared portfolio without the engine. It bought the same 455 coins on
  the same days. Its returns differ in strong years, because in the study each coin's position follows
  its own account: 2021 440% instead of 238%, and 508% instead of 318% over the long term for A. Over
  the short term it lost too: A −68.3%, B −38.7%. The verdict is the same.

**What follows:** not traded. Over the long term it was a riskier way of holding the market, and in the
last two years it lost money while choosing the best coins.

## Study 8: buy the strongest coins and sell the weakest, each week (rules fixed 2026-12-11)

Every week, buy the Futures coins that rose most in the last three weeks and sell (short) those that
fell most, in equal amounts. Why it may earn: studies 4, 6 and 7 bought only, so they rose and fell with
the market. Here a fall of the whole market moves both sides, so what is left is the gap between strong
and weak coins (cross-sectional momentum; Liu, Tsyvinski and Wu, 2019). Study 6 ranked coins every
4 hours and lost to costs; this one decides once a week.

### Data

- Binance USDⓈ-M Futures hourly candles (UTC) against USDT, and every funding rate, from the public
  archive. Daily candles for the ranking are made from the hourly ones.
- **Long term: 2021-01-01 to 2024-12-10**, four blocks: 2021, 2022, 2023, 2024 until 10 December.
- **Short term: 2024-12-10 to 2026-12-10**, four half-year blocks starting 10 December 2024, 10 June
  2025, 10 December 2025, and 10 June 2026.
- **Coins, chosen again before each block:** the 20 USDT perpetual contracts with the highest median
  daily volume in the 30 days before the block, among every contract in the archive, including those
  stopped since. Each needed 90 days of history. Left out: coins tied to a currency or to gold, wrapped
  coins, leveraged tokens, and every contract that Binance labels as following something other than a
  coin (shares such as CRCL, metals, oil, indexes). Only candles before the block were read. The lists
  are in the table below. `1000PEPE` and the like are contracts for 1,000 coins.

| Block | The 20 contracts, by volume |
| --- | --- |
| 2021-01-01 | BTC, ETH, XRP, LTC, LINK, BCH, YFI, SUSHI, ADA, XLM, EOS, BNB, UNI, DOT, ZIL, EGLD, THETA, WAVES, ETC, TRX |
| 2022-01-01 | BTC, ETH, LUNA, SAND, MATIC, SOL, GALA, 1000SHIB, AVAX, MANA, XRP, NEAR, DOT, BNB, ADA, FTM, DOGE, LINK, LTC, SUSHI |
| 2023-01-01 | BTC, ETH, DOGE, XRP, BNB, LTC, MATIC, LINK, MASK, SOL, APE, ADA, CHZ, AXS, ETC, DYDX, FTM, OCEAN, WAVES, EOS |
| 2024-01-01 | BTC, ETH, SOL, AVAX, XRP, ADA, DOGE, MATIC, LINK, OP, BNB, TRB, ARB, INJ, DOT, FIL, NEAR, SEI, DYDX, ATOM |
| 2024-12-10 | BTC, ETH, DOGE, XRP, SOL, 1000PEPE, SUI, ADA, BNB, WIF, XLM, 1000SHIB, WLD, AVAX, HBAR, 1000BONK, NEAR, LTC, TIA, LINK |
| 2025-06-10 | BTC, ETH, SOL, 1000PEPE, XRP, DOGE, SUI, FARTCOIN, TRUMP, MOODENG, WIF, ENA, ADA, BNB, AAVE, LINK, VIRTUAL, AVAX, NEIRO, LTC |
| 2025-12-10 | ETH, BTC, SOL, ZEC, XRP, DOGE, BNB, SUI, HYPE, 1000PEPE, PIPPIN, LINK, AVAX, ADA, ENA, FARTCOIN, BCH, LTC, PUMP, TAO |
| 2026-06-10 | BTC, ETH, SOL, HYPE, ZEC, XRP, DOGE, LAB, BNB, NEAR, WLD, SUI, 1000PEPE, ADA, TON, ONDO, TAO, LINK, AVAX, FIL |

- A missing hour repeats the previous close with no volume. A contract ends at its first stretch of
  more than 72 hours without trading (missing hours or hours with no volume), and its position is
  closed at the last close before it. Binance keeps publishing flat candles for a stopped contract, and
  has given a stopped symbol to a new coin. This ends LUNA on 12 May 2022, MATIC on 3 September 2024
  and TON on 22 June 2026.
- Funding comes from the monthly archive files. A month with no file (TON in 2026) and the last days
  come from Binance's funding API. With these, no funding event is missing while a contract trades.
- These two rules, and leaving out share contracts, were added after the coin choice and the download
  showed the problems, before any run.
- Known weaknesses:
  - Studies 4, 6 and 7 used these months, and study 6 ranked the long-term coins on 4h candles. The
    direction of the market in every block is known.
  - Momentum can crash when the weakest coins jump together. The worst week is a pass rule.
  - Order minimums are not applied; every position is about 1,000 USDT, far above them.

### Strategy

- **When:** at each Sunday's daily close (UTC). Orders fill at Monday's first hourly open. A coin's
  side is kept until the next Sunday's ranking. A block starts with the last ranking before it, and
  everything is closed at its end.
- **Score:** the return of the last 21 days, `close / close 21 days earlier − 1`. A coin needs both
  closes to be ranked, and a Sunday needs at least twice as many ranked coins as places on a side.
- **Candidate A, always both sides:** buy the 4 coins with the highest score and sell the 4 with the
  lowest. Ties go to the alphabetical order.
- **Candidate B, with the trend:** the same, but buy only coins with a score above zero and sell only
  coins with a score below zero. An empty place stays in cash.
- A coin that moves from one side to the other is closed at Monday's open and reopened an hour later,
  because one signal never closes and reverses.
- **How it is run:** each coin has its own engine account of 1,000 USDT, 1x isolated margin, and a
  position uses the whole account. The portfolio has 8 places of 1,000 USDT, so its capital is 8,000
  USDT (6,000 and 10,000 for the neighbours with 3 and 5 coins a side). Its value is that capital plus
  the profits of all the accounts. Every fill and funding payment is in `processPaperCandle`.
- **Emergency stop:** 50% from the entry price, because the engine opens nothing without a stop. If it
  is hit, the coin is reopened at the next hour while it stays in its group.
- Costs per fill: 0.05% slippage and the 0.05% Futures taker fee (normal); double costs double both.
  Funding is always paid. Pass rules use double costs. No daily loss limit or drawdown lock.

The candidates are **A and B: 2**.

### Pass rules

Long term, all of them, at double costs:

1. The portfolio makes a profit.
2. Its daily Sharpe ratio is at least 0.5.
3. It makes a profit in at least 3 of the 4 blocks.
4. Its daily returns move little with Bitcoin's: a correlation between −0.3 and 0.3.
5. Its worst drawdown inside a block is below 40%.
6. No week loses more than 25% of the capital.
7. It still makes a profit without the coin that earned the most.
8. Every neighbour makes a profit: 14 and 28 days of score, 3 and 5 coins a side.
9. At most 5% of 10,000 resamples of the weekly results make no profit.
10. At least 100 positions opened.

Short term, all of them:

11. The portfolio makes a profit.
12. Its daily Sharpe ratio is above zero.
13. At most 20% of the resamples make no profit.

**Passed:** all thirteen; the next step is a paper account, never real money directly. **Rejected:** a
loss at double costs over the long or the short term. **Unclear:** anything else.

Both periods are run once, and nothing is changed afterwards.

### Reported, but not used to decide

Normal costs, no costs, the profit of the long and the short side, funding, emergency stops, each
block, each coin's profit, holding the 20 coins and Bitcoin alone, and the worst weeks.

### Result (run once, 2026-12-11): unclear

**Both candidates are unclear.** They made a profit over the long and the short term at double costs, the
first in these studies to do so, and moved little with Bitcoin. But each failed five or six rules: the
profit was too uneven to count on. Profit is the sum of the blocks' results on 8,000 USDT. Each side's profit includes its funding.

| At double costs | A, both sides | B, with the trend | Holding the 20 |
| --- | --- | --- | --- |
| Long term profit | **+56.1%** | +46.1% | +344.7% |
| Blocks 2021, 2022, 2023, 2024 | +5.4, −8.7, +16.6, +42.8 | −14.2, +20.8, +7.8, +31.7 | +265.7, −79.3, +116.2, +42.1 |
| Daily Sharpe (rule: at least 0.5) | 0.49 | 0.43 | 0.68 |
| Correlation with Bitcoin | 0.10 | 0.05 | |
| Worst drawdown in a block (rule: below 40%) | 41.1% | 53.4% | 79.5% |
| Worst week | −16.4% | −29.5% | |
| Long side / short side (funding included) / funding | +92.1% / −36.0% / −10.5% | +107.3% / −61.1% / −21.7% | |
| Neighbours: 14 and 28 days, 3 and 5 coins | −5.0, −16.3, +91.9, +4.9 | +14.4, +29.1, +88.0, −10.6 | |
| Resamples with no profit (rule: at most 5%) | 25.5% | 33.2% | |
| Short term profit | **+11.7%** | +15.3% | −118.9% |
| Half-years from December 2024 | +2.6, +23.5, −2.1, −12.3 | −6.5, +19.7, +0.9, +1.1 | −35.4, −31.8, −41.1, −10.6 |
| Short term Sharpe | 0.33 | 0.40 | −0.65 |
| Long side / short side (funding included) / funding | −30.6% / +42.3% / +28.6% | −23.5% / +38.7% / +29.9% | |
| Resamples with no profit (rule: at most 20%) | 31.6% | 39.2% | |

- **A fails rules 2, 5, 8, 9 and 13; B fails 2, 5, 6, 8, 9 and 13.** Sharpe 0.49 and a 41.1% drawdown
  missed their limits narrowly, but the neighbours and the resamples did not: two of A's four neighbours
  lost, and a quarter of the resamples made nothing.
- **The two sides took turns.** From 2021 to 2024 the bought coins earned and the sold coins lost; in
  the last two years it was the other way round. Each side alone followed the market; together they
  were nearly independent of it.
- **Funding mattered.** Over the short term the positions received 28.6% of the capital in funding,
  mostly by selling weak coins whose buyers paid to hold them. Over the long term they paid 10.5%.
- Costs were moderate: A made 97.0% without costs and 76.4% at normal costs over the long term, 31.9%
  and 21.8% over the short term. About 100 positions were opened a half-year.
- The best coins were XRP (+2,721 USDT), SOL and BTC over the long term, and ZEC, NEIRO and WIF over the
  short term. The worst were LTC (−1,253) and SUI (−1,426).

**The separate check** (`long-short-study-check.ts`) ranks the coins and simulates each position from the
downloaded files, without the engine. It agrees with the study in all 16 blocks to two decimals, in all
2,240 positions, and in all 64 emergency stops.

**Reported, not used to decide: the emergency stop and the re-entry hurt.** The 50% stops, 34 for A,
lost 11,852 USDT over the long term and 3,950 over the short term, counting each stopped position's
whole result. The coin was reopened an hour later while it stayed in its group, so LAB, which fell about
90% in July 2026, was bought and stopped three times in four days. A first version of the check, which
had no stops, made 53.3% over the long term and 76.5% over the short term. This is not a result: it was
seen after the run, and a position with no stop is not allowed. A new study may try a stop that waits a
week before reopening, with its rules fixed first.

**What follows:** not traded, and no paper account. It is the first idea here that did not simply follow
the market, so it stays open (`idea-long-short-momentum`). A new study would need new rules, fixed
before its run, and months after 10 December 2026 that no study has seen.

## Measurement 1: what changed in crypto from December 2024 (measures fixed 2026-12-11)

Not a strategy: nothing here trades or is passed or rejected. Studies 4 to 8 all did much worse from
December 2024 to December 2026 than in 2021 to 2024. This measures how the market changed, instead of
guessing. The measures and periods were written down before any data was downloaded.

### Data

- Every USDT perpetual contract in Binance's public Futures archive, including stopped ones: daily candles
  (close and USDT volume) and funding events, from January 2021 to November 2026.
- Left out, as in study 8: currency-linked and wrapped coins, leveraged tokens, and contracts Binance
  labels as following shares, metals, oil or indexes.
- Periods: each month, and the eight blocks of studies 6 to 8 (2021, 2022, 2023, 2024 to 10 December, then
  half-years from 10 December 2024). Blocks are compared as 2021–2024 against December 2024 onwards.

### Measures

1. **New contracts:** contracts whose first daily candle falls in each month, and contracts trading at
   each month's end.
2. **Where the volume goes:** each month's share of all USDT volume in BTC, in ETH, in the next 18
   contracts by volume, and in everything else. Also the share of contracts Binance labels "Meme" today;
   stopped meme contracts are missed, so this share is a floor.
3. **Funding:** each month's sum of funding rates, times 12 to give a yearly rate, for BTC, ETH, and the
   median of that month's 20 contracts with most volume. A missing event counts as nothing.
4. **What a new contract does after listing:** for every contract listed from January 2021 to May 2026,
   the return from the close of its first full day to 30, 90 and 180 days later, alone and minus BTC's
   return over the same days. Reported as the median and the share down more than 50% at 180 days, by
   the half-year of listing. A contract that stopped earlier counts at its last close.
5. **Does strength last:** at each month's start, among the 50 contracts with most volume in the month
   before, the next month's return of the 10 that rose most over the past 21 days minus that of the 10
   that rose least. Averaged by block.
6. **Small coins against Bitcoin:** in each block, the share of the 50 contracts with most volume before
   it that rose more than BTC during it.

### Known limits

- Only Binance Futures; its volume is not the whole market, and Bitcoin's share here is a share of this
  volume, not of market value.
- Today's labels are used for past contracts.
- Two years are few. A result describes these years; it does not prove a lasting change.

### Result (measured once, 2026-12-11)

671 contracts, measured from January 2021 to November 2026. A second check read the same numbers from
Binance's live Futures API (`market-change-check.ts`). Listing dates agreed within a day for 547 of 575
contracts; the others were stopped and listed again, which Binance dates from the second listing. BTC's
monthly volume agreed within 0.04% in all 71 months, and funding and returns after listing agreed
exactly in every case checked.

| Year (2026 to November) | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
| --- | --- | --- | --- | --- | --- | --- |
| New contracts a month | 4.7 | 2.0 | 8.1 | 10.8 | **19.8** | 4.3 |
| Contracts trading at the end | 133 | 149 | 246 | 365 | **601** | 644 |
| BTC's share of volume | 36.9% | 33.2% | 33.7% | 32.8% | 27.0% | 32.4% |
| ETH's share | 15.5% | 20.3% | 15.9% | 15.9% | **24.3%** | **25.1%** |
| Next 18 contracts' share | 31.2% | 28.0% | 26.0% | 25.1% | 26.0% | 23.3% |
| Everything else | 16.3% | 18.4% | 24.4% | 26.1% | 22.6% | 19.2% |
| "Meme" contracts (a floor) | 4.2% | 3.4% | 4.0% | 11.8% | 10.0% | 4.8% |
| Funding a year, BTC | 30.6% | 4.2% | 7.9% | 12.0% | 5.1% | 3.4% |
| Funding a year, median of the top 20 | 40.4% | −3.4% | 6.0% | 14.2% | 3.2% | **1.8%** |

| Block | BTC | Median of the 50 most traded | Share beating BTC | Strong minus weak, next month | New a month |
| --- | --- | --- | --- | --- | --- |
| 2021 | +59.6% | +145.3% | 74% | +1.7% | 4.7 |
| 2022 | −64.2% | −84.3% | 12% | −3.1% | 2.0 |
| 2023 | +155.9% | +51.1% | 20% | −5.9% | 8.1 |
| 2024 to 10 December | +130.1% | −3.2% | 16% | +7.9% | 10.8 |
| Dec 2024 | +13.2% | −54.4% | **0%** | +1.2% | 18.8 |
| June 2025 | −16.0% | −45.1% | 16% | **−15.1%** | 20.7 |
| Dec 2025 | −33.4% | −53.1% | 24% | **−16.5%** | 6.7 |
| June 2026 | −3.4% | −18.0% | 36% | +2.0% | 1.4 |

After listing (median, by half-year of listing): 180 days later new contracts were down 49% to 66% in
most half-years since 2021, and 54% to 66% for those listed from mid-2024 (91 to 124 contracts a
half-year until 2026). Against BTC they lost 64% to 90% for listings from 2023 to mid-2025. In 2021 to 2022, 22% to
68% halved within 180 days; from mid-2024, 53% to 68%.

**What this shows:**

- **Small coins have lagged Bitcoin since 2022, not only since December 2024.** In 2023 and 2024 only
  16% to 20% of the 50 most traded beat BTC, while BTC more than doubled. What changed from December
  2024 is that BTC itself stopped rising, so a lag became a large loss: the median coin lost 45% to 54% a
  half-year until June 2026.
- **Listings tripled, then stopped.** About 20 new contracts a month from mid-2024 to late 2025, against
  5 in 2021, and almost all fell. The number listed in 2026 is back to 2021's pace.
- **Volume moved to ETH, not to small coins.** ETH's share rose from about 16% to 25% in 2025 and 2026.
  The share of everything outside the top 20 rose in 2023 and 2024 and has fallen since.
- **Funding nearly disappeared.** The median of the 20 most traded fell from 40% a year in 2021 and 14%
  in 2024 to about 2% in 2026.
- **Strength reversed for a year.** From June 2025 to June 2026, the 10 strongest of the past 21 days did
  15% to 17% worse than the 10 weakest over the next month. This is why buying strength lost. It
  measured 50 contracts held for a month; study 8's 20 contracts held for a week still earned in the
  June 2025 block, so the two do not measure the same thing.
- Nothing here proves the change will last. The last block (from June 2026) is calmer on every measure.

## Forward test 1: two ideas on months nobody has seen (rules fixed 2026-12-11)

Every month from 2021 to November 2026 has now been used by a study or by measurement 1, so no new test on
them can be trusted. These two ideas are tested only on the weeks after the live account starts. Both are
run by a live paper portfolio for Felix (Futures), and the decision uses a replay of the same weeks from
Binance's archive with the same code. Nothing here uses real money.

### When

- **Start:** the first Monday 00:00 UTC on or after the day the live portfolio account runs, and no earlier
  than 14 December 2026. The date is added here in its own commit when it starts.
- **Fixed on 2026-12-11:** the live portfolios Felix A (idea A) and Felix B (idea B) were created that day,
  so the test starts on **Monday 14 December 2026, 00:00 UTC** and ends on **Monday 14 June 2027, 00:00 UTC**.
  The coins of idea A are chosen at the start and on 15 March 2027. Positions of idea B opened before
  15 March 2027 are judged. Idea B was kept unchanged although Binance listed only one new coin perpetual
  in the 95 days before (CTUSDT): the user chose this knowing it will likely be unclear for too few positions.
- **End:** 26 weeks later. Nothing is changed in between. A monthly progress report is shown, and never
  used to decide.

### Idea A: buy the strongest, sell the weakest, each week

Study 8's candidate A with one change, decided from study 8's lesson before any of these weeks exist.

- **Coins:** the 20 USDT perpetual contracts with the highest median daily USDT volume over the 30 days
  before the start, chosen again after 13 weeks. Each needs 90 days of trading. Left out, as in study 8:
  currency-linked and wrapped coins, leveraged tokens, and contracts Binance labels as following anything
  but a coin.
- **Each Sunday's daily close (UTC):** rank them by `close / close 21 days earlier − 1`. Buy the 4 highest
  and sell the 4 lowest. Fills are at Monday's first hourly open, on hourly candles, with every funding event.
- **Each coin has its own account of 1,000 USDT at 1x isolated margin.** A position uses the whole account.
  The capital is 8 places of 1,000 USDT: 8,000.
- **Emergency stop:** 50% from the Sunday close.
- **The change:** a coin whose stop was hit stays out until the next ranking. Clarified on 2026-12-11, before
  any of the test's weeks existed: a coin may enter only in the first two hours after a ranking (the second
  after a change of side), so being out later in the week means its stop was hit. The first wording measured
  the stop from the current Sunday, which differs from the entry's stop for a coin held several weeks.
  The rule uses time alone, so the replay and the live account agree. On study 8's blocks (mechanics only,
  never judged): 1,169 positions and 0 reopened in the week of their stop, against 1,210 and 34 without it.
- A coin that moves to the other side is closed at the open and reopened an hour later.

### Idea B: sell new contracts

Measurement 1 found that new contracts fell more than half within 180 days in most half-years. Seen on
past data, so only new weeks can test it.

- **Which:** every USDT perpetual coin contract whose first UTC day of trading is on or after the start,
  with the same exclusions as idea A.
- **Entry:** sell at the first hourly open after its first full UTC day (the day after its listing day).
- **Each has its own account of 1,000 USDT at 1x isolated margin.** At most 20 open at once; a later one
  is skipped and the count is reported.
- **Emergency stop:** 80% above the close before entry, below where a 1x short is liquidated. No re-entry.
- **Exit:** 90 days after entry, or at the last close if the contract stops.
- Positions opened in the first 13 weeks are judged, because their 90 days end within the test. Later ones
  run, and are reported only.

### Costs and checks

- The live account uses the normal Futures costs: 0.05% fee and 0.05% slippage per fill, and every funding
  event. The decision uses the archive replay at double costs.
- **The live account and the replay must agree:** the same positions, opened at the same hours. If they do
  not, the difference is explained and the replay decides.
- **How (added 2026-12-11, before the start; no rule changed):** `pnpm forward-test:replay` replays both
  ideas from Binance's archive with the shared rules (`forward-test.ts`, `forward-test-replay.ts`) and the
  engine, at normal and double costs. It uses the stored choices of coins, compares the live accounts'
  orders with the replay's at normal costs (coin, hour and side), and applies the pass rules below at double
  costs. Before the end it prints progress only. It reports every hour or 8-hour funding event the archive
  lacks: a missing hour is left out of the ranking as live, a missing 8-hour funding event counts as zero.
  The limit of 20 counts the positions held or waiting at the new contract's entry hour, as the live
  runner does when it creates the account. A trial on past weeks (`--trial <Monday>`) checks mechanics only.

### Pass rules, separately for each idea, at double costs

Idea A:

1. The 26 weeks make a profit.
2. Its worst drawdown is below 25%.
3. Its daily returns move little with Bitcoin's: a correlation between −0.3 and 0.3.
4. No week loses more than 15% of the capital.
5. At least 60 positions opened.
6. At most 20% of 10,000 resamples of the weekly results make no profit.

Idea B:

7. The average position makes a profit.
8. At least 20 positions opened in the first 13 weeks.
9. It still makes a profit without its best position.
10. At most 25% of the positions hit the emergency stop.
11. At most 20% of 10,000 resamples of the positions' results make no profit.

**Passed:** all of an idea's rules; it then trades on paper for another 26 weeks before any step toward real
money. **Failed:** a loss at double costs (rule 1 or 7). **Unclear:** anything else, including too few
positions.

## Study 9: a Futures grid, as the user traded it (rules fixed 2026-12-11)

The user traded Binance's Futures grid bot on SOLUSDT and BNBUSDT at 3x, choosing long or short from the
trend they saw, with a range of about ±8% (for example 72 to 85) and a stop just outside it (70). These
rules turn that into a fixed method. Every month from 2021 to November 2026 has been seen, so history can
only **reject** the idea here; only a later forward test, with rules added in their own commit, can pass it.

### The grid

- **Coins:** SOLUSDT and BNBUSDT, USDⓈ-M Futures, each in its own account of 1,000 USDT, isolated margin.
- **Leverage:** 1x and 3x, run side by side. The decision uses 1x; 3x is reported.
- **When a grid starts:** at the first UTC day close (the 1-minute candle that ends the day) with no grid
  running. Orders start at the next minute's open.
- **Side:** long when that daily close is above the average of the last 50 daily closes (including it),
  otherwise short.
- **Range:** 8% below and 8% above that close, in 20 equal steps (21 price levels, a step of 0.8% of the
  close).
- **Size:** each step holds `equity × leverage / (20 × close)` coins, fixed for the grid's life.
  *Corrected 2026-12-11, before any run:* with that size a short grid's margin outgrows its cash
  in the top steps, so they could never fill. Each step holds instead `0.99 × equity × leverage /
  (sum of the prices where the 20 steps open)` coins: the close for the steps held from the start,
  and each other step's own level. A full grid then uses the equity as margin, keeping 1% for fees.
  An order the cash still cannot pay waits.
- **Start:** a long grid buys at market the 10 steps above the close and rests a buy at each level below
  and a sell at each level above. A short grid sells the 10 steps below at market and mirrors the rest.
- **Each fill** rests the opposite order one level away: a buy at a level rests a sell one level up, and a
  sell rests a buy one level down.
- **Stop:** 2.8% beyond the losing edge of the range (below for a long, above for a short), as the user's
  70 under 72. It closes the whole position at market and ends the grid.
- **Range left on the winning side:** when a 1-minute close is beyond the winning edge, the grid ends and
  closes anything left at the next open.
- **After a grid ends,** the next starts at the next daily close, with a new side and range.

### Fills, on 1-minute candles

- A resting order fills at its own price only when the price **passes through** it (a buy needs a low
  below it, a sell a high above it), never on a touch.
- An order rested by a fill can fill only from the next minute.
- Within one minute the order of the high and the low is unknown, so the adverse side comes first: if the
  stop is reached, the orders on the way to it fill, then the stop, and nothing on the other side does.
- A stop that the open has already passed fills at the open, as everywhere else.
- **Costs, normal:** resting orders pay Binance's regular USDⓈ-M maker fee, 0.02%, plus 0.05% slippage;
  market orders (start, stop, end) pay the 0.05% taker fee plus 0.05% slippage. **Double** doubles both.
  Every funding event is paid on the position held.
- Liquidation uses isolated margin, the position's average price and Binance's lowest maintenance margin
  rate, as for every Futures account. A liquidation ends the grid.
- The fills are part of the shared engine (`processPaperCandle`), so the backtest and a later paper account
  use one code path.

### The historical check (run once)

- **Period:** 10 December 2024 to 10 December 2026, Binance's archived 1-minute Futures candles and every
  funding event; the 50-day average uses the days before.
- **Rejected:** the two coins together lose money at double costs with 1x.
- Otherwise it may go to a forward test, whose rules and start are added here in their own commit before
  it runs. Reported for both coins and both leverages, at normal and double costs: profit, worst drawdown,
  grids and how each ended (stop, winning edge, liquidation), the share of time inside the range, fees
  against grid profit, and how holding each coin did.

### Pass rules of the later forward test, fixed now

At double costs with 1x, over 26 weeks on both coins together:

1. A profit.
2. Worst drawdown below 25%.
3. At least 15 grids ended.
4. A profit without the best grid.
5. At most 20% of 10,000 resamples of the grids' results make no profit.
6. No 3x account liquidated.

**Passed:** all six; then 26 more weeks on paper before any step toward real money. **Failed:** a loss
(rule 1). **Unclear:** anything else.

### Result of the historical check (run once, 2026-12-11): REJECTED

1-minute Futures candles from 10 December 2024 to 10 December 2026, no missing minute or funding event.
Profit on 1,000 USDT per account:

| Coin | Costs | 1x | worst drawdown | 3x | worst drawdown |
| --- | --- | --- | --- | --- | --- |
| SOLUSDT | normal | −49.6% | 57.1% | −95.2% | 97.0% |
| SOLUSDT | double | −72.4% | 75.5% | −99.2% | 99.5% |
| BNBUSDT | normal | −35.7% | 49.6% | −84.2% | 92.2% |
| BNBUSDT | double | −52.0% | 60.1% | −93.5% | 96.2% |

- **Decision:** both coins together at double costs with 1x lost 1,243.6 USDT of 2,000 (worst drawdown
  67.2%), so the grid is rejected and gets no forward test. Holding the coins lost 71.2% (SOL) and 33.5% (BNB).
- **Grids:** SOL 112 (37 long, 75 short): 65 ended on the winning edge, 46 at the stop, 1 at the end. BNB 60
  (33 long, 27 short): 35, 24 and 1. None was liquidated, even at 3x; 3x lost through stops that were three
  times as large.
- **Why it lost:** at 1x and normal costs a winning grid made about 25 USDT on average, and a stopped one lost
  about 46 to 50. More than half the grids won, but not enough to pay for the stops. The price was inside the
  range 90% (SOL) and 95% (BNB) of the time; the money was lost in the other 5 to 10%.
- **Costs** were not the main cause: fees were 137 USDT for SOL and 69 for BNB at normal costs and 1x, against
  losses of 496 and 357. Without its best grid, every run lost more.
- These months were seen before, so this can reject the method, not prove anything else. Other ranges, steps
  or stops chosen after seeing this result would be fitted to it.

## Study 10: buy the coins that fell most, sell those that rose most (rules fixed 2026-12-11)

Chan's *Algorithmic Trading* (chapter 4) shows the simplest cross-sectional reversal rule: each day buy
the stocks that did worst against the average and sell those that did best. Study 8 did the opposite over
21 days. This study asks whether coins revert over one day or one week. Every month here was seen by
studies 4 to 8, though never with this signal, so a pass leads only to a forward test, never to money.

### Data

Study 8's data, unchanged: its 20 coins chosen again before each block, its hourly USDⓈ-M candles and
funding, its rule that ends a contract at its first stretch of more than 72 hours without trading, and its
two periods: **long term** 2021-01-01 to 2024-12-10 in four blocks, **short term** 2024-12-10 to
2026-12-10 in four half-years.

### Strategy

- **Score:** a coin's return over the last `lookback` days, `close / close lookback days earlier − 1`,
  on UTC daily closes made from hourly candles. A ranking needs at least twice as many scored coins as
  places on a side.
- **Reversal:** buy the 4 coins with the **lowest** score and sell the 4 with the **highest**. Ties go
  to the alphabetical order. Both sides always, whatever the market did.
- **Candidate A, daily:** ranked at every daily close with a 1-day score; positions held one day.
- **Candidate B, weekly:** ranked at each Sunday's daily close with a 7-day score; positions held one
  week.
- Orders fill at the first hourly open after the ranking. A coin that stays on its side keeps its
  position; a coin that leaves its group is closed. A coin that moves from one side to the other is
  closed and reopened an hour later, because one signal never closes and reverses. A ranking missing for
  lack of coins leaves no positions until the next one.
- **Difference from the book:** the book gives every stock a weight proportional to its distance from
  the average. Here the 4 farthest on each side get equal weight, because each coin trades in its own
  engine account with its whole equity, as in study 8.
- **How it is run:** as study 8. Each coin has its own account of 1,000 USDT, 1x isolated margin, a
  position uses the whole account, and the portfolio's capital is 8,000 USDT (6,000 and 10,000 for 3
  and 5 coins a side). Every fill and funding payment is in `processPaperCandle`.
- **Emergency stop:** 50% from the entry price, because the engine opens nothing without a stop. A
  stopped coin is reopened at the next hour while it stays in its group, as in study 8.
- Costs per fill: 0.05% slippage and the 0.05% Futures taker fee (normal); double costs double both.
  Funding is always paid. Pass rules use double costs.

The candidates are **A and B: 2**.

### Neighbours

- A: a 2-day and a 3-day score (still ranked daily), and 3 and 5 coins a side.
- B: a 5-day and a 10-day score (still ranked each Sunday), and 3 and 5 coins a side.

### Pass rules

Study 8's thirteen rules, unchanged, for each candidate:

Long term, all of them, at double costs:

1. The portfolio makes a profit.
2. Its daily Sharpe ratio is at least 0.5.
3. It makes a profit in at least 3 of the 4 blocks.
4. Its daily returns move little with Bitcoin's: a correlation between −0.3 and 0.3.
5. Its worst drawdown inside a block is below 40%.
6. No week loses more than 25% of the capital.
7. It still makes a profit without the coin that earned the most.
8. Every neighbour makes a profit.
9. At most 5% of 10,000 resamples of the weekly results make no profit.
10. At least 100 positions opened.

Short term, all of them:

11. The portfolio makes a profit.
12. Its daily Sharpe ratio is above zero.
13. At most 20% of the resamples make no profit.

**Passed:** all thirteen; the next step is a forward test with rules added here in their own commit,
never real money directly. **Rejected:** a loss at double costs over the long or the short term.
**Unclear:** anything else. Both periods are run once, and nothing is changed afterwards.

### Reported, but not used to decide

Normal costs, no costs, the costs paid, the profit of the long and the short side, funding, emergency
stops, each block, the best and worst coins, holding the 20 coins and Bitcoin alone, the worst weeks,
and the correlation of each candidate's daily returns with study 8's candidate A.

### Result (run once, 2026-12-11): rejected

**Both candidates are rejected:** each lost at double costs over the long and the short term. Profit is the
sum of the blocks' results on 8,000 USDT.

| | A, daily | B, weekly | Holding the 20 |
| --- | --- | --- | --- |
| Long term, double costs | **−279.3%** | **−41.6%** | +344.7% |
| Long term, normal costs | −95.3% | −7.6% | |
| Long term, no costs | +137.7% | +27.7% | |
| Blocks 2021 to 2024, double | −31.9, −79.4, −84.2, −83.8 | +59.4, −59.3, −11.6, −30.1 | |
| Short term, double costs | **−233.6%** | **−90.0%** | −118.9% |
| Short term, normal costs | −148.1% | −74.9% | |
| Short term, no costs | −51.7% | −59.4% | |
| Positions (long / short term) | 9,051 / 4,445 | 1,395 / 686 | |
| Correlation with Bitcoin (long term) | 0.00 | 0.06 | |
| Correlation with study 8's A (long / short) | −0.02 / 0.09 | −0.24 / −0.24 | |

- **A fails rules 1, 2, 3, 5, 7, 8, 9, 11, 12 and 13; B fails 1, 2, 3, 5, 6, 7, 8, 9, 11, 12 and 13.**
  Neighbours were not run, because neither made a profit over the long term.
- **Before costs, coins did revert from one day to the next in 2021 to 2024:** A made 137.7% without
  costs, most of it in 2021 (+97.3%). But it opened about 2,300 positions a year, and costs took about
  417% of the capital over four years at double costs, 233% at normal costs.
- **From December 2024 the reversal was gone even before costs:** A lost 51.7% and B 59.4% with no costs
  at all. Without costs, A lost in three of the four half-years and B in two.
- Funding was small for A (+3.6% long term). B paid 6.7% and 15.0%, because it sold coins that had risen,
  whose buyers were paid funding.
- **The separate check** (`reversal-study-check.ts`) ranks the coins and simulates each position from the
  downloaded files, without the engine. It agrees with the study in all 16 blocks to two decimals, in all
  15,577 positions, and in all 181 emergency stops.

**What follows:** not traded. The idea is closed (`idea-cross-sectional-reversal`, FAILED). A version with
cheaper orders or fewer trades would be a new idea fitted to these months, so it needs months nobody has used.

## Study 11: does funding pay for a two-sided position on smaller coins? (rules fixed 2026-12-11)

Study 5 closed the Spot-plus-Futures-short idea on our five large coins and said nothing about smaller
ones. Smaller coins often have higher funding, because more traders there want leverage. This repeats
study 5's calculation, unchanged, on study 8's twenty coins. It is again only a calculation, which
flatters the idea, to decide whether a full two-sided test is worth building.

### Data

- Study 8's coins, funding and hourly Futures candles, unchanged: twenty coins chosen before each
  block, and a contract ends at its first stretch of more than 72 hours without trading.
- **Deciding period: 2024-12-10 to 2026-12-10**, in study 8's four half-years. The years 2021 to 2024,
  study 8's long term, are only reported, as in study 5.
- **A coin counts only if Binance sells it on Spot for USDT.** Binance's public archive must hold a
  Spot daily candle for the block's first day and for its last day, under the Futures name or under
  that name without a leading "1000". A coin that fails is left out of that block and reported.
- Each coin's position starts at the block's start and ends at the block's end, or at the end of
  its Futures history. Each block is counted on its own, so A opens and closes in every block.

### Calculation

Study 5's code (`funding-carry.ts`) with study 5's settings, unchanged:

- Capital is twice the position: one part buys the coin, one is the margin of a 1x short.
- Income is the sum of the funding rates while open, on a constant position.
- Opening both sides costs 0.25% of the position and closing them another 0.25% (0.10% Spot fee,
  0.05% Futures fee, 0.05% slippage per fill). Cash not in a position earns 4% a year.
- **A, always open.** **B, only when it pays:** opens when the last 7 days of funding scaled to a
  year reach 15%, and closes below 5%. **C, perfect hindsight,** shows the ceiling and never passes.
- The block's result is the mean over its coins, each with an equal part of the capital, and the
  time after a coin's history ends earns cash interest. It is written as a yearly return.

### When the idea goes on

A or B must reach all of these by itself, at normal costs, in the deciding period:

1. At least **6% a year** on the capital over the two years.
2. At least 4% a year in at least 3 of the 4 half-years.
3. At least half of the coin half-years above 4% a year.

If neither does, the idea is closed on these coins too. If one does, the next step is a full test
with both prices, double costs, and its own rules, which needs the engine to hold Spot and
Futures together. It is not a pass for trading.

### Reported, but not used to decide

Double costs, cash earning 0%, each half-year and the four long-term years, coins left out for
having no Spot market, the share of time B is open, C, and the best and worst coins.

### Result (run once, 2026-12-11): closed

Neither A nor B meets rules 1 and 2. Yearly return on the capital, normal costs, 4% on idle cash:

| | Two years | 2024-12 | 2025-06 | 2025-12 | 2026-06 |
| --- | --- | --- | --- | --- | --- |
| Needed | 6.0% | 4.0% (3 of 4) | | | |
| A, always open | 0.4% | 0.5% | 0.7% | −0.7% | 1.0% |
| B, only when it pays | 3.9% | 3.5% | 4.0% | 4.0% | 3.9% |
| C, perfect hindsight | 4.0% | 4.0% | 4.0% | 4.0% | 4.0% |
| Only cash | 4.0% | 4.0% | 4.0% | 4.0% | 4.0% |

- **Even perfect hindsight never opens a position in the deciding period**, as on the five large coins.
  The smaller coins' funding was higher at times, but never long enough to pay 0.50% in and out.
- B passes rule 3 (51 of 72 coin half-years above 4%) only because of the interest on cash: without
  it, B earns 0.0%. It was open 4.8% of the time.
- A, coin half-years: none above 4%. Best LTC 2.6%, ADA 2.5%, LINK 2.4%; worst ENA −6.2%, TAO −4.0%,
  TRUMP −3.7%, whose funding was often negative.
- Double costs: A −0.1%, B 3.7%. Cash earning 0%: A 0.4%, B 0.0%, C 1.2%.
- **The long term shows when it worked:** A 2021 18.7%, 2022 −1.9%, 2023 2.4%, 2024 6.1%; B 19.3%, 4.0%,
  4.5%, 6.7%. Like study 5, the reward was large in 2021 and has mostly gone.
- Left out for having no Spot market: MATIC in 2024 (renamed POL), FARTCOIN and MOODENG in 2025-06,
  HYPE, PIPPIN and FARTCOIN in 2025-12, HYPE, LAB and TON in 2026-06.
- **The separate check** (`carry-universe-check.ts`) adds each coin's funding directly, without study 5's code, and gives the same
  return for A in all 8 blocks to one decimal.

**What follows:** no two-sided engine is built. Funding carry is closed on the large and the smaller
coins alike. It could be looked at again only if funding returns to levels like 2021, which Cara's room
shows as it happens.

## Rules for every study from study 12 (fixed 2026-12-11)

An investigation on 2026-12-11 found no calculation error in studies 1 to 11, but three ways their results were
hard to read: no trade lists for studies 1 to 6, the account's limits mixed into the signal's result, and about
56 candidates tried with no bar that rises with that number. From study 12 on, these hold in addition to each
study's own rules. Past studies and forward test 1 are not changed.

1. **Every trade is kept.** A study saves its results with `saveStudyResults`
   (`apps/worker/src/backtesting/study-results.ts`): every trade of every candidate, period and cost level (none,
   normal, double), and one standard set of metrics (`summarizeTrades`): trades, win rate, profit factor, average win
   and loss, payoff, expectancy, the result without the best five trades, and longs and shorts apart.
2. **The signal is reported apart from the account.** Each candidate runs twice: as the account (3% daily limit and
   the 10% drawdown lock) and signal-only (`signalOnly`, both limits off, the same costs and risk per trade). A pass
   needs a profit at double costs in **both** runs over the deciding period. Profit only with the limits is unclear:
   the limits cut losses, they don't make an edge.
3. **Every candidate is counted.** The rules commit adds the study's candidates, neighbours excepted, to
   `apps/worker/src/research/candidates.ts`; results cannot be saved for one that is missing. A pass also needs a
   **deflated Sharpe ratio of at least 0.95** (`deflatedSharpe`, Bailey and López de Prado 2014). It is taken on the
   daily returns of the account run at double costs over the deciding period. It counts every registered candidate
   (56 before study 12), and the spread of the study's own candidates' Sharpe ratios.
4. **The sample is sized first.** Each study's rules name the least number of trades it needs to be judged.
   Fewer means unclear, not passed.
5. **One pipeline.** Each study is a `StudySpec` run by `pnpm study <id>` (`docs/research-framework.md`),
   which enforces rules 1 to 4, refuses rules changed after a run, and refuses confirmatory work on data the
   ledger (`apps/worker/src/research/data-ledger.ts`) marks as used. Decisions are ACCEPT (passed),
   REJECT (failed) or INCONCLUSIVE (unclear).

## Measurement 2: market behaviour, before any new strategy (rules fixed 2026-12-11)

A measurement, not a study: nothing here is a trading candidate, and no result here may trade. A behaviour
found here becomes a candidate only through a later study with its own rules. Every month from 2021 to
November 2026 has already been seen by studies 1 to 11 or measurement 1, so **neither period below is
unseen**; the validation period only checks that a behaviour did not belong to one era. The script stays
outside the repository; this section and the report record what it did.

### Data (inventory on 2026-12-11)

- **P5:** the five large coins (BTC, ETH, SOL, XRP, BNB), USDⓈ-M Futures hourly OHLCV from 15 September 2020
  (Binance archive in `.study-cache`) to 30 September 2024, then the database's hourly candles to
  30 November 2026. Daily candles are built from hours (UTC). Funding: archive to November 2024, then the
  database. Survivorship: five coins large today (as studies 1 to 3).
- **PX:** daily close and USDT volume of 671 USDⓈ-M perpetuals from November 2020 to November 2026,
  delisted contracts included (measurement 1's archive). Each month, the 50 with the highest median daily
  volume over the 30 days before it, with 90 days of history. Closes only: no high or low, no funding per day.
- **Spot and Futures together:** hourly Spot and Futures candles, mark price and premium index candles,
  for the five coins only, from 1 October 2024. Funding for 22 contracts from October 2024.
- **Missing:** order books, bid and ask, trades, latency, and depth. Nothing here can show whether a price
  difference could have been traded at the prices seen.

### Periods and costs

- **Development:** 2021-01-01 to 2023-12-31. **Validation:** 2024-01-01 to 2026-11-30. Each year also
  reported apart.
- **Costs per round trip:** Futures 0.2% normal, 0.4% double; Spot 0.3% normal, 0.6% double; a Spot and
  Futures pair 0.5% normal, 1.0% double. P5 Futures holdings also pay their real funding.
- **No lookahead:** every signal uses closes up to its own candle and is measured from the next open (P5)
  or the next close (PX). Thresholds that need history (quantiles, medians) use only the past.

### Hypotheses (15 primary tests)

Regimes, P5 daily. Trend: |30-day return| above its 30-day volatility (σ·√30). High volatility: 30-day
volatility above its own median to date. Frequency, run length, transitions and each year are described.
- **R1:** the volatility regime at a day's close predicts the next 30 days' volatility better than chance.

Momentum:
- **M1** (P5): the sign of the 30-day return predicts the next 7 days (Sunday to Sunday).
- **M2** (P5): the sign of a day's return predicts the next day's.
- **M3** (PX): the top tenth by 21-day return beats the bottom tenth over the next 7 days.
- **M4** (P5): a close above the 20-day high is followed by a higher 5-day return than other days.
- **M5** (P5): such a breakout on volume above 1.5 times the 20-day median does better than one without.
- **M6** (P5): a 30-day return in the top 5% of the coin's past is followed by a lower 7-day return
  (exhaustion).

Mean reversion:
- **V1** (P5): a day whose return is beyond 2 standard deviations of the 30 days before reverses over the
  next 1, 3 and 5 days (bought after a fall, sold after a rise). The 3-day horizon is primary.
- **V2** (PX): the same on the 50 most traded coins.
- **V3** (P5): an hour beyond 3 standard deviations of the 168 hours before reverses over the next 6 hours.

Cross-asset:
- **C1** (P5): Bitcoin's hourly return leads the others' next hour.
- **C2** (P5): a day where a coin moves more than 2 standard deviations apart from Bitcoin (after its beta)
  is followed by the gap closing over the next 3 days.

Spot, Futures and funding:
- **A1:** the hourly gap between Futures and Spot closes exceeds a pair's round-trip cost often enough
  to matter (in more than 1% of hours).
- **A2:** the sign of the funding rate persists: the last 30 days' funding predicts the next 30 days'.
- **A3:** the funding gap between the contracts with the highest and lowest funding persists for 30 days.

### Statistics and verdicts

- Events of one coin closer together than their horizon are dropped after the first. Events on the same
  day are averaged first, so each day counts once. The t statistic is taken on those daily values.
  Weekly tests use non-overlapping weeks.
- **Bonferroni:** 15 tests, so significance needs p < 0.0033 (two-sided).
- **Strong evidence:** significant in development, the same sign with p < 0.05 in validation, a profit after
  **double** costs in both periods, the same sign in at least 4 of 5 coins (or both halves of the PX
  coins), and at least 100 independent observations per period.
- **Weak evidence:** significant before costs in at least one period, but failing any other strong rule.
- **No evidence:** not significant before costs in either period.
- **Insufficient data:** fewer than 100 observations in a period, or data needed is missing.
- Reported where they apply: sample size, frequency, mean and median return, the spread of returns,
  volatility, worst move against (MAE) and best move for (MFE) over the horizon, time to recover, and the
  result before and after costs.

### Result (run 2026-12-11)

**Strong evidence: none of the 15.** Full report: "Trafind: market behaviour and edge discovery (measurement 2)".

| Test | Before costs: development, then validation (p) | After double costs (dev / val) | Verdict |
| --- | --- | --- | --- |
| M1 30-day sign, next week | +2.39% (0.0012), +0.95% (0.063) a week | +2.06% / +0.81% | Weak: every year 2020–2026 and all 5 coins positive, shrinking from 4.4% to 0.6% a week |
| V1 and V2 reversal after a 2-sigma day | −2.91% (0.0005) and −1.74% (0.003) in development | negative | Rejected: moves after large up days continued (post hoc, untested) |
| M3 winners minus losers, top 50 | +0.13% (0.88), +3.31% (0.011) | −0.34% / +2.88% | No evidence by the rules: only from 2024, no funding in the data |
| M2, M4, M5, V3, C1, C2, R1 | not significant | negative or not applicable | No evidence |
| A1 Futures vs Spot gap | 4 of 94,920 coin-hours above 0.5% | — | No evidence |
| A2, A3 funding persistence | sign repeats 83–84%; gap persists (p < 1e-7) | carry closed by studies 5 and 11; price risk dominates the gap | Insufficient (fewer than 100 independent dates) |
| M6 exhaustion | 2 and 15 events | — | Insufficient |

Volatility clusters (this month's predicts next month's: correlation 0.62 and 0.37), but R1's binary test did not
pass. Correlation with Bitcoin rose for every coin (SOL 0.42 in 2021, 0.88 in 2026). Proposed next: M1 on the
point-in-time 50 most traded perpetuals with real funding, as study 12 with its own rules. Its history run can
only reject it, and a pass needs new weeks.

## Study 12: each coin's own 30-day trend, held a week (rules fixed 2026-12-11)

The first study through the shared pipeline (`pnpm study 12`, `apps/worker/src/research/studies/study-12.ts`).
Measurement 2's best lead was 30-day time-series momentum: positive in every year from 2020 and in all five coins
it measured, but on coins chosen because they are large today, and shrinking from 4.4% to 0.56% a week. This study
asks whether it survives coins chosen without hindsight and the real engine.

**Kind: exploratory.** Every month of Futures history up to 2026-12-10 has been used by earlier studies or
measurements (the data ledger), so no confirmatory test on history is possible. The runner caps the decision at
INCONCLUSIVE. What this study decides is whether the lead earns a forward test:

- **Rejected as a lead** if the candidate fails any rule below.
- **Earns a forward test** if it meets every rule. That forward test gets its own rules commit before it starts, on
  months after 2026-12-14, and is the only way this idea can be accepted.

**Coins.** Study 8's point-in-time list: before each of 8 blocks (2021, 2022, 2023, 2024-01-01 to 2024-12-10, then
half-years to 2026-12-10), the 20 USDT perpetuals with the highest 30-day volume, delisted contracts included,
stablecoins, gold, wrapped and index contracts left out. Same cached hourly candles and funding as study 8; a
contract ends at its first stretch of more than 72 hours without trading. Each block's accounts start fresh at
$1,000 a coin, and blocks are joined in order.

**Signal.** At each Sunday's daily close (UTC), each coin of the block whose close 30 days earlier exists gets a
side: long if its close is higher than 30 days ago, short if lower, none if equal (`rankTimeSeriesMomentum`). The
side holds for 7 days; a ranking from before the block's eve is not used. Trades go through the engine on hourly
candles with the weekly long-short strategy (study 8): entry at the next hour's open, a change of side takes two
hours, a distant 50% emergency stop because the engine opens nothing without one. Fees, slippage and every real
funding event are charged.

**Account.** The pipeline's default Futures account: 1% risk per trade with the 50% stop (about 2% of equity a
position), the 3% daily loss limit and the 10% drawdown lock; and signal-only (`signalOnly`) beside it. Costs: none,
normal (taker fee and slippage), double.

**Candidate and neighbours.** One candidate, `Own trend 30 days, weekly` (registered: 57 candidates in all).
Neighbours, never chosen: 21 and 35 days. (45 days would need more history than the cached 35 days before each
block.)

**Pass rules (the pipeline's defaults)**, over 2021-01-01 to 2026-12-10 at double costs:
1. Net profit above 0 in the account run **and** the signal-only run.
2. Deflated Sharpe ratio of the account run's daily returns at least 0.95, counting 57 candidates. The spread of
   Sharpe ratios used is at least 1/√(days), what luck alone gives, because one candidate has no spread of its own.
3. Holm-adjusted p-value of the daily returns at most 0.05 (one candidate, so the plain one-sided p-value).
4. At most 20% of block-bootstrap resamples (blocks of 20 days, 10,000 resamples) without a profit.
5. Both neighbours profitable at double costs.
6. Still profitable without the five best trades.
7. At least 300 trades; fewer means unclear.

Also reported, not judged: each block apart, longs and shorts apart, and the cost of funding.

**Known limits.** (Corrected 2026-12-11, after the run: positions still open at a block's end are closed at its last
close by the engine, with the exit fee and slippage, as every backtest does. The rules first said no exit fee;
the result is unchanged, because the engine did this all along.) Twenty
coins per block, not the fifty measurement 2 suggested: the larger list would need new downloads, and twenty is
what studies 8 and 10 judged.

### Result (run 2026-12-11, once, after rules commit 8078b29)

**The lead is rejected: no forward test.** The pipeline's decision is INCONCLUSIVE (the cap for exploratory
work), and the candidate fails two of the seven rules, so by this study's rules it does not earn a forward test.

| Rule (double costs, 2021-01-01 to 2026-12-10) | Result | Pass |
| --- | --- | --- |
| Net profit, account run / signal-only run | +$1,050 / +$1,022 | yes |
| Deflated Sharpe ratio, 57 candidates | 0.23 (needs 0.95) | **no** |
| Holm p-value | 0.116 (needs 0.05) | **no** |
| Bootstrap resamples without a profit | 5.1% (at most 20%) | yes |
| Neighbours 21 and 35 days | +$242, +$712 | yes |
| Without the five best trades | +$580 | yes |
| Trades | 1,413 (at least 300) | yes |

The profit is small for the money at work: about $20,000 of accounts per block (20 coins at $1,000) and a daily
Sharpe ratio of 0.034 (about 0.65 a year). Most of it came from 2021:

| Block | Longs | Shorts | Total |
| --- | --- | --- | --- |
| 2021 | +716 | +15 | +731 |
| 2022 | −199 | +273 | +73 |
| 2023 | +258 | −87 | +171 |
| 2024 to 12-10 | +108 | −81 | +27 |
| 2024-12-10 | −72 | +66 | −5 |
| 2025-06-10 | −61 | +17 | −44 |
| 2025-12-10 | −45 | +88 | +43 |
| 2026-06-10 | −8 | +61 | +53 |

(Closed trades only, at double costs; positions open at a block's end are left out.) Since 2024-12-10 the four
blocks together made about $47 on $20,000: the same shrinking measurement 2 saw on five coins. Profit factor 1.45,
win rate 42%; longs +$698 and shorts +$351 overall.

**Independent check.** A separate calculation from the same daily closes, without the engine (each Sunday, the
sign of the 30-day return times the next week's return, 2% of $1,000 a coin, no fees or funding), gives +$1,342
in all, with 2021 the largest block (+$741) and every block from 2024-12-10 small. The engine gives +$1,145 to
+$1,187 at no fees; the gap is hourly entries, the two-hour change of side, funding and compounding. Same sign,
same scale, same pattern.

**What it means.** The trend effect on these coins is real enough to show a profit, but too weak to tell from luck
once 57 tried candidates are counted, and almost all of it is from 2021. Nothing here trades. Candidate register:
REJECTED.

## Discovery batch b1: EMA trend on 4h candles, 12 generated hypotheses (rules fixed 2026-12-12)

The first batch of Quinn's Strategy Discovery (`apps/worker/src/research/batches/b1.json`, run as study `d-b1`
by `pnpm study d-b1`). It asks whether holding the side of a fast EMA against a slow one, on 4h candles, long or
short, pays on Futures coins chosen without hindsight. Studies 1 and 3 tried EMA crosses on five large coins
only; this is the first test on the point-in-time list.

**Hypotheses.** Template `ema-trend-4h` over a grid, 12 points, each its own registered hypothesis:

- `fast` 10, 20, 30 and `slow` 60, 120 candles of 4h;
- stop at 2 or 3 times the 14-candle ATR on 4h candles, taken at the decision;
- long while EMA(fast) is above EMA(slow) at a 4h close, short while below; one signal never closes and
  reverses, so a change of side takes two hours.

Each point's neighbours are the points one grid step away on one axis (3 or 4 each). The batch is
exploratory: the best a point can get is a lead.

**Data and accounts.** Study 8's 20 most traded USDT perpetuals before each of its 8 blocks (2021-01-01 to
2026-12-10), each coin with its own 1,000 USDT account, fresh each block, trading on 1h candles with every
funding payment; up to 35 days of history before a block for the EMAs. Features always see 2 × `slow` 4h
candles ending at the decision, so a point with `slow` 120 needs 40 days and stays flat for its block's first
5 days or so.

**Rules (study 12's, unchanged).** Costs: none, normal (0.05% fee, 0.05% slippage) and double. A point is
rejected unless every one of these holds at double costs; a point that meets them all is a lead:

- net profit above 0 in the account and in the signal-only run;
- at least 300 trades;
- deflated Sharpe ratio at least 0.95, counted over every registered candidate (69 with this batch);
- Holm-adjusted p-value at most 0.05 over the batch's 12 points;
- at most 20% of block-bootstrap resamples without profit;
- every neighbour profitable;
- still profitable without its five best trades.

A lead earns nothing but a confirmatory study with its own rules commit, on data nobody has seen, and then a
forward test. The batch is run once; its file is never edited after.

### Result (run 2026-12-12, once, after rules commit e150613)

**No lead.** 3 of 12 points are rejected (a loss at double costs) and 9 are not proven: every one fails the
deflated Sharpe ratio (at most 0.10 against 0.95, over 69 candidates) and Holm (adjusted p 1.000 for all).
`pnpm study d-b1`; files in `apps/worker/research-results/d-b1`.

| fast / slow, ATR stop | Trades | Account, double costs | Signal only | Deflated Sharpe | No-profit resamples | Without best 5 |
| --- | --- | --- | --- | --- | --- | --- |
| 10 / 60, 2x | 4,335 | +120 | +3,654 | 0.01 | 48% | −1,331 |
| 10 / 60, 3x | 5,400 | +1,375 | +3,724 | 0.03 | 30% | +71 |
| 10 / 120, 2x | 3,532 | +507 | +8,346 | 0.02 | 42% | −820 |
| 10 / 120, 3x | 3,893 | +2,699 | +6,612 | 0.09 | 15% | +1,282 |
| 20 / 60, 2x | 3,759 | −1,563 (rejected) | +4,523 | 0.00 | 66% | −2,758 |
| 20 / 60, 3x | 4,534 | +1,502 | +4,266 | 0.04 | 28% | +132 |
| 20 / 120, 2x | 3,104 | −149 (rejected) | +7,575 | 0.01 | 52% | −1,285 |
| 20 / 120, 3x | 3,400 | +2,891 | +6,545 | 0.10 | 14% | +1,447 |
| 30 / 60, 2x | 3,563 | −1,070 (rejected) | +5,039 | 0.00 | 62% | −2,229 |
| 30 / 60, 3x | 3,907 | +1,987 | +4,607 | 0.06 | 21% | +376 |
| 30 / 120, 2x | 2,839 | +347 | +7,085 | 0.01 | 45% | −869 |
| 30 / 120, 3x | 3,000 | +2,304 | +6,049 | 0.07 | 19% | +872 |

What it shows, none of it a lead:

- **Small against the capital.** The best point made +2,891 on about 160 accounts of 1,000 USDT over six years,
  about 1.8% in all.
- **Mostly 2021 to 2023.** Every point made money in 2021 and lost in 2024 in the account run. From 2024-12-10
  on, the 2x-stop points with `slow` 60 lost 1,661 to 2,276; the four best (3x stop, or `slow` 120) made at most
  +894.
- **The account's limits cost more than they saved.** The signal-only run, without the 3% daily and 10% drawdown
  limits, made +3,654 to +8,346 on every point; the account run locked many accounts early. This is not a
  reason to loosen the limits: signal-only results have the same statistical weakness, and a later study that
  changed the limits would need its own rules first.
- **Wider stops did better on every pair** (3x against 2x ATR), and `slow` 120 better than 60 since December
  2024. Both are observations on data now used, not settings to choose.

Batch b1's twelve hypotheses stay registered (69 candidates in all) and this period of Futures history is
used for EMA trend on 4h.
