# Lina batch c-futures-1-b1

A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.

Budget after the batch: 12 of 96 trials, 12 of 96 executions, 0.56 of 480 minutes.
No direction closed.

| Hypothesis | Name | Proposer | Direction | State | Event-days | Mean d | p | Guards failed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| h-13ebb3489bee | momentum: 20-hour return above 5% | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | REJECTED | 1529 | -1.050% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 1 blocks, fewer than 6 |
| h-faec1fa6c853 | reversal: 20-hour return below -5% | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1411 | 1.250% | 0.0001 |  |
| h-3dd38c38ef96 | overextended: 20-hour return above 8% | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 1182 | 0.980% | 0.0001 |  |
| h-b16ebd1df4bc | breakout: close above the highest high of the 50 hours ending 2 hours earlier | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | REJECTED | 1490 | -0.583% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-5bdd3d043af1 | breakdown: close below the lowest low of the 50 hours ending 2 hours earlier | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | REJECTED | 1262 | -1.026% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-d9c1f0ccd01d | volume spike on a rising candle | hand-written-smoke-v1 | USD_M_FUTURES/1h/candle+volume/universe | REJECTED | 1678 | -0.232% | 0.9956 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-a62c2005d34e | volume spike on a falling candle | hand-written-smoke-v1 | USD_M_FUTURES/1h/candle+volume/universe | REJECTED | 1577 | -0.254% | 1.0000 | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |
| h-c4c0f1471b2d | oversold: 14-hour RSI below 25 | hand-written-smoke-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 695 | 1.363% | 0.0001 |  |
| h-5ddcb899b255 | overbought: 14-hour RSI above 75 | hand-written-smoke-v1 | USD_M_FUTURES/1h/indicator/universe | LEAD | 952 | 0.625% | 0.0001 |  |
| h-77e26b36f9a9 | crowded longs: last funding above 0.05% | hand-written-smoke-v1 | USD_M_FUTURES/1h/funding/universe | REJECTED | 289 | 0.156% | 0.2895 | not positive without the best five days; positive in 4 blocks, fewer than 6 |
| h-412c4ecf8d1e | crowded shorts: mean of the last 3 funding rates below 0 | hand-written-smoke-v1 | USD_M_FUTURES/1h/funding/universe | REJECTED | 1693 | 0.108% | 0.0924 | positive in 4 blocks, fewer than 6 |
| h-1603806b52b4 | leader: 20-hour return in the top tenth of the coins | hand-written-smoke-v1 | USD_M_FUTURES/1h/price/universe | LEAD | 2154 | 0.556% | 0.0001 |  |



