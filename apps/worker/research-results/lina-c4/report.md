# Lina smoke batch c-futures-1-b1

Campaign c-futures-1 (commit fdfa81bbddf819f9bd8f44551af62af3b57dfb7b), rules lina-rules-v3, batch level 0.0125.
A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.

Registered 12; leads 5. Budget used: 12 of 12 trials, 12 of 12 executions, 0.56 of 60 minutes, 0 data requests.
Journal: 38 lines, tip 628af44af553be64. Invariants: all hold.

| Hypothesis | Name | State | Event-days on A | Mean d | p (Leg 2) | Screen | Guards failed | Lead |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| h-13ebb3489bee | momentum: 20-hour return above 5% | READY | 1529 | -1.050% | 1.0000 | no | mean excess not above 0; not positive without the best five days; positive in 1 blocks, fewer than 6 |  |
| h-faec1fa6c853 | reversal: 20-hour return below -5% | READY | 1411 | 1.250% | 0.0001 | passed |  | LEAD |
| h-3dd38c38ef96 | overextended: 20-hour return above 8% | READY | 1182 | 0.980% | 0.0001 | passed |  | LEAD |
| h-b16ebd1df4bc | breakout: close above the highest high of the 50 hours ending 2 hours earlier | READY | 1490 | -0.583% | 1.0000 | no | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |  |
| h-5bdd3d043af1 | breakdown: close below the lowest low of the 50 hours ending 2 hours earlier | READY | 1262 | -1.026% | 1.0000 | no | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |  |
| h-d9c1f0ccd01d | volume spike on a rising candle | READY | 1678 | -0.232% | 0.9956 | no | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |  |
| h-a62c2005d34e | volume spike on a falling candle | READY | 1577 | -0.254% | 1.0000 | no | mean excess not above 0; not positive without the best five days; positive in 0 blocks, fewer than 6 |  |
| h-c4c0f1471b2d | oversold: 14-hour RSI below 25 | READY | 695 | 1.363% | 0.0001 | passed |  | LEAD |
| h-5ddcb899b255 | overbought: 14-hour RSI above 75 | READY | 952 | 0.625% | 0.0001 | passed |  | LEAD |
| h-77e26b36f9a9 | crowded longs: last funding above 0.05% | READY | 289 | 0.156% | 0.2895 | no | not positive without the best five days; positive in 4 blocks, fewer than 6 |  |
| h-412c4ecf8d1e | crowded shorts: mean of the last 3 funding rates below 0 | READY | 1693 | 0.108% | 0.0924 | no | positive in 4 blocks, fewer than 6 |  |
| h-1603806b52b4 | leader: 20-hour return in the top tenth of the coins | READY | 2154 | 0.556% | 0.0001 | passed |  | LEAD |
