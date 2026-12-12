# Lina batch c-futures-1-b2

A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.

Budget after the batch: 24 of 96 trials, 24 of 96 executions, 0.93 of 480 minutes.
No direction closed.

| Hypothesis | Name | Proposer | Direction | State | Event-days | Mean d | p | Guards failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| h-c144b82d8797 | six or more rising candles in a row | grid-v1 | USD_M_FUTURES/1h/candle/universe | LEAD | 1195 | 0.347% | 0.0001 |  |
| h-14b345111819 | six or more falling candles in a row | grid-v1 | USD_M_FUTURES/1h/candle/universe | LEAD | 1100 | 0.454% | 0.0001 |  |
| h-0ca584aedbde | four rising candles in a row | grid-v1 | USD_M_FUTURES/1h/candle/universe | REJECTED | 2075 | -0.180% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-81e27a1a6457 | oversold: 14-hour RSI below 25, held 12 hours | mutation-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 679 | 1.751% | 0.0001 |  |
| h-1e459d366901 | close 5% below its 50-hour EMA | grid-v1 | USD_M_FUTURES/1h/indicator+price/universe | LEAD | 991 | 1.580% | 0.0001 |  |
| h-3b8e9d24a97c | close 5% above its 50-hour EMA | grid-v1 | USD_M_FUTURES/1h/indicator+price/universe | LEAD | 1334 | 1.053% | 0.0001 |  |
| h-216c8ee6353e | close 10% below its 200-hour EMA | grid-v1 | USD_M_FUTURES/1h/indicator+price/universe | LEAD | 720 | 1.590% | 0.0001 |  |
| h-a53465d2b912 | reversal: 20-hour return below -5%, held 24 hours | mutation-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1445 | 1.404% | 0.0001 |  |
| h-a5fc8cfb2d81 | 5-hour drop of 5% on three times the volume | grid-v1 | USD_M_FUTURES/1h/price+volume/universe | LEAD | 402 | 1.354% | 0.0001 |  |
| h-bc7fb8927ed3 | 5-hour rise of 5% on three times the volume | grid-v1 | USD_M_FUTURES/1h/price+volume/universe | LEAD | 752 | 0.574% | 0.0001 |  |
| h-d9e67cd5d9a1 | volume five times its 20-hour mean | grid-v1 | USD_M_FUTURES/1h/volume/universe | REJECTED | 1205 | 0.042% | 0.3614 | not positive without the best five days; positive in 5 blocks, fewer than 6 |
| h-648dff80cc07 | volume three times its 50-hour mean | grid-v1 | USD_M_FUTURES/1h/volume/universe | REJECTED | 1850 | -0.184% | 0.9967 | mean excess not above 0; not positive without the best five days; positive in 1 blocks, fewer than 6 |

## Proposals examined

| Proposal | Name | Proposer | State | Reasons |
| --- | --- | --- | --- | --- |
| h-c144b82d8797 | six or more rising candles in a row | grid-v1 | READY |  |
| h-14b345111819 | six or more falling candles in a row | grid-v1 | READY |  |
| h-0ca584aedbde | four rising candles in a row | grid-v1 | READY |  |
| h-81e27a1a6457 | oversold: 14-hour RSI below 25, held 12 hours | mutation-v1 | READY |  |
| h-1e459d366901 | close 5% below its 50-hour EMA | grid-v1 | READY |  |
| h-3b8e9d24a97c | close 5% above its 50-hour EMA | grid-v1 | READY |  |
| h-216c8ee6353e | close 10% below its 200-hour EMA | grid-v1 | READY |  |
| h-a53465d2b912 | reversal: 20-hour return below -5%, held 24 hours | mutation-v1 | READY |  |
| h-a5fc8cfb2d81 | 5-hour drop of 5% on three times the volume | grid-v1 | READY |  |
| h-bc7fb8927ed3 | 5-hour rise of 5% on three times the volume | grid-v1 | READY |  |
| h-d9e67cd5d9a1 | volume five times its 20-hour mean | grid-v1 | READY |  |
| h-648dff80cc07 | volume three times its 50-hour mean | grid-v1 | READY |  |
