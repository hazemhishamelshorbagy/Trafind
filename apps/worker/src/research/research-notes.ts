/**
 * What: Everything research has taught us so far: sources, lessons, and ideas.
 * Why: One reviewed list that `pnpm research` copies into the database. Nothing here may
 * decide a trade; an idea first needs a study in docs/strategy-research.md.
 */
import type { SaveResearchNoteInput } from "@trafind/database";
import { RESEARCH_SOURCES } from "./research-sources.js";

const LESSONS: readonly SaveResearchNoteInput[] = [
  {
    slug: "own-studies-2026",
    kind: "LESSON",
    title: "Our first three studies: 1 of 12 candidates passed, then proved unsteady",
    titleAr: "أول 3 دراسات لينا: واحدة من 12 نجحت، وبعدها طلعت مش ثابتة",
    summary:
      "EMA cross 20/100 on 4h made 11.2% in development and 9.7% in the hidden six months, but about 2.6% a year on 2021 to 2024. Breakouts, trading against funding, and two open interest ideas failed. Details: docs/strategy-research.md.",
    summaryAr:
      "EMA cross 20/100 على 4 ساعات كسبت 11.2% في فترة التطوير و9.7% في الستة شهور المخفية، لكن حوالي 2.6% في السنة على 2021–2024. أفكار الـ breakout وعكس الـ funding وفكرتين open interest ما نجحوش. التفاصيل في docs/strategy-research.md.",
    limits: "Five coins that are large today and move together.",
    limitsAr: "خمس عملات كبيرة النهارده وبتتحرك مع بعض.",
    evidence: "GOOD",
    reading: "OWN_WORK",
  },
  {
    slug: "trend-ensemble-result-2026",
    kind: "LESSON",
    title: "Study 4: the paper's trend rules lost money on new months",
    titleAr: "الدراسة الرابعة: قواعد بحث الاتجاه خسرت على شهور جديدة",
    summary:
      "Our code matched the paper on old data (Sharpe 0.05 apart on average). On 20 coins from March 2025 to December 2026 it lost 2.7% at double costs and 1.5% at normal costs, while holding lost 62%. It protected the money mainly by staying in cash: 6.6% was invested on average.",
    summaryAr:
      "الكود بتاعنا طابق البحث على البيانات القديمة (متوسط فرق Sharpe كان 0.05). لكن على 20 عملة من مارس 2025 لديسمبر 2026 خسر 2.7% بضعف التكلفة و1.5% بالتكلفة العادية، والاحتفاظ بالعملات خسر 62%. الحماية جت أساسًا من البقاء كاش: المتوسط المستثمر كان 6.6% بس.",
    limits:
      "One period of 21 months, mostly falling. It does not prove that trend following never works.",
    limitsAr: "فترة واحدة 21 شهر، ومعظمها سوق نازل. ده مش إثبات إن تتبع الاتجاه عمره ما بينفع.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["catching-crypto-trends-2025"],
  },
  {
    slug: "funding-carry-result-2026",
    kind: "LESSON",
    title: "Study 5: funding no longer pays for a two-sided position",
    titleAr: "الدراسة الخامسة: الـ funding ما بقاش يغطي مركز بجهتين",
    summary:
      "From December 2024 to December 2026, buying our five coins on Spot and selling them on Futures would have earned 1.0% a year on the capital, against 4% assumed for cash. Opening only when funding was high gave 3.9%, almost all of it interest. Even with perfect hindsight, staying in cash was better. In 2021 it earned 16.4%.",
    summaryAr:
      "من ديسمبر 2024 لديسمبر 2026، شراء عملاتنا الخمسة في Spot وبيعها في Futures كان هيكسب 1.0% في السنة على رأس المال، مقابل 4% افترضناها للكاش. والفتح وقت الـ funding العالي بس جاب 3.9%، تقريبًا كلها فايدة الكاش. وحتى لو عارفين المستقبل، الكاش كان أحسن. في 2021 كانت الفكرة بتكسب 16.4%.",
    limits: "Only five large coins. Price gaps, liquidation, and rebalancing were left out.",
    limitsAr: "5 عملات كبيرة بس. ومن غير حساب فرق السعر بين الجهتين والتصفية وإعادة الموازنة.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["crypto-carry-bis-2023", "perpetual-futures-2024"],
  },
  {
    slug: "five-strategies-result-2026",
    kind: "LESSON",
    title: "Study 6: five specified strategies all lost after costs",
    titleAr: "الدراسة السادسة: الخمس استراتيجيات خسروا كلهم بعد التكلفة",
    summary:
      "Regime trend, band fade, coin ranking, squeeze breakout, and RSI(2) were tested on 2021 to 2024 and on the two years after, 29 versions in all. All lost at double costs in at least one period. The ADX regime label did not predict straighter moves, and the band fade's rule can never trigger. Without costs some earned, so costs and frequent trading decided.",
    summaryAr:
      "اتعمل اختبار لاتجاه حسب حالة السوق، والارتداد من الباندز، وترتيب العملات، وكسر الضغط، وRSI(2) على 2021–2024 وعلى السنتين اللي بعدهم، 29 نسخة في المجموع. كلهم خسروا بضعف التكلفة في فترة واحدة على الأقل. علامة حالة السوق بالـ ADX ما توقعتش حركة أوضح، وقاعدة الارتداد من الباندز مستحيل تتحقق. بعضهم كسب من غير تكلفة، يعني التكلفة وكتر الصفقات هما اللي حسموا.",
    limits: "Five large coins (ten for ranking). Rules were tested exactly as written, including unclear ones read as documented.",
    limitsAr: "5 عملات كبيرة (و10 لترتيب العملات). القواعد اتختبرت زي ما هي مكتوبة، والغامض منها اتفسّر زي ما هو موثّق.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["costs-decide"],
  },
  {
    slug: "weekly-momentum-result-2026",
    kind: "LESSON",
    title: "Study 7: weekly strongest coins rose with the market and fell with it",
    titleAr: "الدراسة السابعة: أقوى العملات كل أسبوع طلعت مع السوق ونزلت معاه",
    summary:
      "Holding the 4 strongest of 20 coins each week made 318% from 2021 to 2024, less than holding all 20 (376%), with a worse drawdown. From December 2024 to December 2026 it lost 52% at double costs. Costs were small; the signal itself lost in the recent years.",
    summaryAr:
      "مسك أقوى 4 من 20 عملة كل أسبوع كسب 318% من 2021 لـ 2024، أقل من الاحتفاظ بالـ 20 كلهم (376%) وبهبوط أسوأ. ومن ديسمبر 2024 لديسمبر 2026 خسر 52% بضعف التكلفة. التكلفة كانت صغيرة؛ الإشارة نفسها هي اللي خسرت في السنين الأخيرة.",
    limits: "20 coins chosen by volume before each block; one engine account per coin, which a shared-portfolio check confirmed in direction but not in size.",
    limitsAr: "20 عملة متختارة بحجم التداول قبل كل فترة؛ وحساب منفصل لكل عملة، والمراجعة بمحفظة واحدة أكدت الاتجاه بس مش الحجم.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["common-risk-factors-2019", "five-strategies-result-2026"],
  },
  {
    slug: "long-short-result-2026",
    kind: "LESSON",
    title: "Study 8: buying strong and selling weak coins earned in both periods, but unevenly",
    titleAr: "الدراسة التامنة: شراء القوي وبيع الضعيف كسب في الفترتين، بس مش بثبات",
    summary:
      "Every Sunday, buying the 4 strongest and selling the 4 weakest of 20 Futures coins made 56% on the capital from 2021 to 2024 and 12% from December 2024 to December 2026, at double costs, while holding lost 119% in the second period. It moved little with Bitcoin. But two of four neighbouring settings lost, and a quarter of resampled histories made nothing. The bought and sold sides took turns, and funding paid 29% in the recent years.",
    summaryAr:
      "كل يوم حد، شراء أقوى 4 وبيع أضعف 4 من 20 عملة Futures كسب 56% على رأس المال من 2021 لـ 2024 و12% من ديسمبر 2024 لديسمبر 2026 بضعف التكلفة، والاحتفاظ بالعملات خسر 119% في الفترة التانية. وكانت حركتها قليلة الارتباط بالبيتكوين. لكن 2 من 4 إعدادات قريبة خسروا، وربع التواريخ المعاد سحبها ما كسبتش. جهة الشراء وجهة البيع كانوا بيتبادلوا المكسب، والـ funding دفع 29% في السنين الأخيرة.",
    limits:
      "Verdict unclear, so not traded. A 50% emergency stop with re-entry an hour later lost much, which was seen only after the run. 20 coins by volume, one engine account per coin; a separate check matched every position.",
    limitsAr:
      "الحكم غير واضح، فمش هنتداول بيها. وقف الطوارئ 50% مع الرجوع بعد ساعة خسّر كتير، وده اتشاف بعد التشغيل بس. 20 عملة بحجم التداول، وحساب لكل عملة؛ ومراجعة منفصلة طابقت كل مركز.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["common-risk-factors-2019", "weekly-momentum-result-2026"],
  },
  {
    slug: "market-change-2026",
    kind: "LESSON",
    title: "What changed in crypto from December 2024: measured, not guessed",
    titleAr: "إيه اللي اتغير في الكريبتو من ديسمبر 2024: بالقياس مش بالتخمين",
    summary:
      "On 671 Binance Futures contracts: small coins have lagged Bitcoin since 2022, and from December 2024 Bitcoin stopped rising, so the median of the 50 most traded lost 45% to 54% a half-year. New contracts rose to about 20 a month in 2025 and most fell over half within 180 days. Volume moved to ETH (16% to 25%), not to small coins. Median funding fell from 40% a year in 2021 to about 2% in 2026. From June 2025 to June 2026 past winners did 15% to 17% worse than past losers the next month.",
    summaryAr:
      "على 671 عقد Futures في Binance: العملات الصغيرة متأخرة عن البيتكوين من 2022، ومن ديسمبر 2024 البيتكوين نفسه وقف، فالعملة المتوسطة من أكتر 50 تداولًا خسرت 45% لـ 54% كل نص سنة. العقود الجديدة وصلت حوالي 20 في الشهر في 2025، وأغلبها وقع أكتر من النص خلال 180 يوم. حجم التداول راح للإيثيريوم (من 16% لـ 25%) مش للعملات الصغيرة. متوسط الـ funding نزل من 40% في السنة في 2021 لحوالي 2% في 2026. ومن يونيو 2025 ليونيو 2026 العملات اللي كانت قوية عملت أسوأ من الضعيفة بـ 15% لـ 17% في الشهر اللي بعده.",
    limits:
      "Binance Futures only; Bitcoin's share is of its volume, not of market value. Today's meme labels miss stopped contracts. Two years are few, and the block from June 2026 is calmer on every measure.",
    limitsAr:
      "Binance Futures بس؛ ونصيب البيتكوين هنا من حجم التداول مش من قيمة السوق. تصنيف الـ meme النهارده بيفوّت العقود اللي اتقفلت. وسنتين فترة قليلة، والفترة من يونيو 2026 أهدى في كل المقاييس.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["weekly-momentum-result-2026", "long-short-result-2026", "funding-carry-result-2026"],
  },
  {
    slug: "own-trend-beats-ranking",
    kind: "LESSON",
    title: "A coin's own trend is better supported than ranking coins",
    titleAr: "اتجاه العملة نفسها دليله أقوى من ترتيب العملات",
    summary:
      "What we read supports following each coin's own trend more than buying the strongest and selling the weakest coins.",
    summaryAr: "اللي قريناه بيدعم إننا نمشي مع اتجاه كل عملة لوحدها، أكتر من إننا نشتري الأقوى ونبيع الأضعف.",
    limits: "Our own trend strategy made only about 2.6% a year on 2021 to 2024, and the paper's rules lost money after March 2025.",
    limitsAr: "استراتيجية الاتجاه بتاعتنا كسبت حوالي 2.6% في السنة بس على 2021–2024، وقواعد البحث خسرت بعد مارس 2025.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["realistic-momentum-han", "catching-crypto-trends-2025", "common-risk-factors-2019", "own-studies-2026", "trend-ensemble-result-2026"],
  },
  {
    slug: "costs-decide",
    kind: "LESSON",
    title: "Trading costs decide whether a fast strategy lives",
    titleAr: "التكلفة هي اللي بتحدد الاستراتيجية السريعة تعيش ولا لأ",
    summary:
      "Without the drawdown lock, our open interest breakout on 1h made 17.8% before fees and slippage and lost 7.3% at double costs, over 527 trades. The papers also find that frequent trading suffers most from costs. Fewer, longer trades are safer.",
    summaryAr:
      "من غير قفل الخسارة، فكرة open interest breakout على ساعة كسبت 17.8% قبل الرسوم والانزلاق، وخسرت 7.3% بضعف التكلفة على 527 صفقة. والأبحاث كمان لقت إن التداول الكتير هو أكتر حاجة بتتأثر بالتكلفة. صفقات أقل وأطول أأمن.",
    limits: "Cheaper limit orders could change this, but they are not always filled.",
    limitsAr: "أوامر Limit الأرخص ممكن تغيّر ده، بس مش دايمًا بتتنفذ.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["own-studies-2026", "realistic-momentum-han", "catching-crypto-trends-2025"],
  },
  {
    slug: "published-results-shrink",
    kind: "LESSON",
    title: "Published results can vanish when someone checks the code",
    titleAr: "نتايج منشورة ممكن تختفي لما حد يراجع الكود",
    summary:
      "One strategy from a respected journal fell from 4.07% to 0.05% a week after corrections. So we rebuild every idea with our own engine, no future data, and double costs.",
    summaryAr:
      "استراتيجية منشورة في مجلة علمية محترمة نزلت من 4.07% لـ 0.05% في الأسبوع بعد التصحيح. عشان كده بنبني كل فكرة بمحركنا، من غير بيانات مستقبل، وبضعف التكلفة.",
    limits: "One example does not show how common this is.",
    limitsAr: "مثال واحد ما بيقولش المشكلة منتشرة قد إيه.",
    evidence: "GOOD",
    reading: "MAIN_PARTS",
    basedOn: ["trend-factor-2025", "trend-factor-revisited-2026"],
  },
  {
    slug: "carry-shrank",
    kind: "LESSON",
    title: "Earning the spot-futures gap has become much harder",
    titleAr: "المكسب من فرق Spot وFutures بقى أصعب بكتير",
    summary:
      "The gap averaged about 10% a year until early 2022, and trading it earned far less in 2022 and 2023. With our costs, opening and closing both sides takes about 0.50% of the position. Funding of 0.01% every 8 hours is 11% a year on the position, but only about 5.5% on the money needed for both sides without leverage.",
    summaryAr:
      "متوسط الفرق كان حوالي 10% في السنة لحد بداية 2022، والتداول عليه كسب أقل بكتير في 2022 و2023. بتكلفتنا، فتح وقفل الجهتين بياخد حوالي 0.50% من حجم المركز. وfunding قيمته 0.01% كل 8 ساعات يعني 11% في السنة على المركز، لكن حوالي 5.5% بس على الفلوس المطلوبة للجهتين من غير رافعة.",
    limits: "The last figures are our arithmetic, not a test. Real funding changes all the time and can turn negative.",
    limitsAr: "الأرقام الأخيرة حسبة مننا مش اختبار. والـ funding الحقيقي بيتغير طول الوقت وممكن يبقى بالسالب.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["crypto-carry-bis-2023", "perpetual-futures-2024", "basis-compression-2025"],
  },
  {
    slug: "compare-with-holding",
    kind: "LESSON",
    title: "Always compare with simply holding the coins",
    titleAr: "لازم نقارن دايمًا بمجرد الاحتفاظ بالعملات",
    summary:
      "Holding our five coins returned 255% in 2023 and lost 67% in 2022. A bot is only worth its effort if it gives a better return for the risk than holding. Every new study must report this.",
    summaryAr:
      "الاحتفاظ بعملاتنا الخمسة كسب 255% في 2023 وخسر 67% في 2022. البوت يستاهل تعبه بس لو عائده مقابل الخطر أحسن من الاحتفاظ. كل دراسة جديدة لازم تعرض المقارنة دي.",
    limits: "These coins were chosen because they are large today, which flatters holding.",
    limitsAr: "العملات دي اتختارت لأنها كبيرة النهارده، وده بيجمّل نتيجة الاحتفاظ.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["own-studies-2026"],
  },
  {
    slug: "clean-test-data",
    kind: "LESSON",
    title: "A fair test needs coins and months nobody has used",
    titleAr: "الاختبار العادل محتاج عملات وشهور محدش استخدمها",
    summary:
      "The trend paper ends in March 2025, and we had only tested five coins. So study 4 used 20 other coins from 20 March 2025, which can no longer test this idea. Coins must be chosen by their trading volume before the test, including coins that were delisted later.",
    summaryAr:
      "بحث الاتجاه بينتهي في مارس 2025، وكنا اختبرنا 5 عملات بس. عشان كده الدراسة الرابعة استخدمت 20 عملة تانية من 20 مارس 2025، وما ينفعش نختبر بيهم الفكرة دي تاني. لازم نختار العملات بحجم تداولها قبل الاختبار، ومنها العملات اللي اتشالت من البورصة بعد كده.",
    limits:
      "Coins move together, so these months are not fully independent of the ones we saw. About 21 months is short.",
    limitsAr: "العملات بتتحرك مع بعض، فالشهور دي مش مستقلة تمامًا عن اللي شفناه. وحوالي 21 شهر مدة قصيرة.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["catching-crypto-trends-2025", "own-studies-2026"],
  },
  {
    slug: "proof-needs-years",
    kind: "LESSON",
    title: "A modest edge needs years of results before luck is unlikely",
    titleAr: "الميزة المتوسطة محتاجة سنين نتايج قبل ما نستبعد الحظ",
    summary:
      "The book multiplies the daily Sharpe ratio by the square root of the number of days, and asks for at least 2.33 for a 1% chance of pure luck. By our arithmetic, a yearly Sharpe ratio of 1 needs about 5.4 years, and 2 needs about 1.4 years. A few months of practice trading can show a fault, but cannot prove an edge.",
    summaryAr:
      "الكتاب بيضرب Sharpe اليومي في جذر عدد الأيام، وبيطلب 2.33 على الأقل عشان احتمال الحظ يبقى 1%. بحسابنا، Sharpe سنوي قيمته 1 محتاج حوالي 5.4 سنة، و2 محتاج حوالي 1.4 سنة. كام شهر تدريب ممكن يكشفوا عيب، بس ما يثبتوش ميزة.",
    limits:
      "This assumes steady, normally spread returns, and one strategy tried once. Crypto has bigger jumps, and trying many strategies needs even stronger proof. The book shows that other ways of testing give other answers.",
    limitsAr:
      "ده بافتراض عوائد ثابتة وتوزيعها طبيعي، واستراتيجية واحدة اتجربت مرة واحدة. الكريبتو قفزاته أكبر، وتجربة استراتيجيات كتير محتاجة دليل أقوى. والكتاب نفسه بيوضح إن طرق اختبار تانية بتدي إجابات مختلفة.",
    evidence: "GOOD",
    reading: "MAIN_PARTS",
    basedOn: ["chan-algorithmic-trading-2013"],
  },
  {
    slug: "exit-fits-entry",
    kind: "LESSON",
    title: "The exit must fit the reason for the entry",
    titleAr: "طريقة الخروج لازم تناسب سبب الدخول",
    summary:
      "Trend following: cut losses with a stop and let profits run. Mean reversion: take profit when the price returns, and leave when too much time has passed. A close stop can spoil mean reversion by selling just before the return.",
    summaryAr:
      "تتبع الاتجاه: نقفل الخسارة بوقف ونسيب المكسب يكمّل. الرجوع للمتوسط: ناخد الربح لما السعر يرجع، ونخرج لو الوقت طال. ووقف الخسارة القريب ممكن يبوّظ الرجوع للمتوسط، لأنه بيبيع قبل الرجوع على طول.",
    limits:
      "One author's experience outside crypto. Our engine still requires a stop on every entry, because a coin may never come back. So a reversal idea would need a distant safety stop plus a time limit, and a test.",
    limitsAr:
      "خبرة كاتب واحد بره الكريبتو. والمحرك بتاعنا لسه بيطلب وقف خسارة مع كل دخول، لأن العملة ممكن ما ترجعش أبدًا. فأي فكرة رجوع للمتوسط محتاجة وقف أمان بعيد مع حد زمني، ومحتاجة اختبار.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["chan-stop-loss-2007", "chan-momentum-2011"],
  },
];

const IDEAS: readonly SaveResearchNoteInput[] = [
  {
    slug: "idea-trend-ensemble",
    kind: "IDEA",
    ideaStatus: "FAILED",
    title: "1. Long-only trend ensemble on daily candles",
    titleAr: "1. مجموعة اتجاهات، شراء بس، على شموع يومية",
    summary:
      "Failed study 4 on 20 other coins from 20 March 2025: it lost 2.7%. The idea was to use the paper's rules unchanged. Why it might have earned: people react slowly and then follow the crowd, so strong moves can continue. Nine windows avoid betting on one lucky setting, and daily decisions keep costs low.",
    summaryAr:
      "فشلت في الدراسة الرابعة على 20 عملة تانية من 20 مارس 2025: خسرت 2.7%. الفكرة كانت نستخدم قواعد البحث زي ما هي. ليه كان ممكن تكسب: الناس بتتأخر في رد فعلها وبعدين تمشي ورا بعض، فالحركة القوية ممكن تكمّل. و9 فترات بدل رقم واحد بتقلل الاعتماد على الحظ، والقرار اليومي بيقلل التكلفة.",
    limits:
      "The tested months were mostly a falling market, where a long-only idea earns little. A new test needs new data.",
    limitsAr:
      "شهور الاختبار كان معظمها سوق نازل، والشراء بس مكسبه قليل فيه. وأي اختبار جديد محتاج بيانات جديدة.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["catching-crypto-trends-2025", "trend-ensemble-result-2026", "clean-test-data"],
  },
  {
    slug: "idea-funding-carry",
    kind: "IDEA",
    ideaStatus: "FAILED",
    title: "2. Buy spot, sell futures, and collect funding",
    titleAr: "2. شراء Spot وبيع Futures وتحصيل الـ funding",
    summary:
      "Closed by study 5: funding from December 2024 to December 2026 did not beat cash. The idea was to hold equal amounts on both sides, so the price direction hardly matters, and only while funding is high enough to pay the costs. Why it might have earned: traders who want leverage pay for it. It would have been a different source of profit from trends.",
    summaryAr:
      "اتقفلت في الدراسة الخامسة: الـ funding من ديسمبر 2024 لديسمبر 2026 ما كانش أحسن من الكاش. الفكرة كانت نمسك نفس الكمية في الجهتين، فاتجاه السعر تقريبًا ما يفرقش، وبس لما الـ funding يكفي التكلفة. ليه كان ممكن تكسب: اللي عايز رافعة مالية بيدفع تمنها. وده مصدر ربح مختلف عن الاتجاه.",
    limits: "Only our five coins were checked. It could be looked at again if funding returns to levels like 2021.",
    limitsAr: "راجعنا عملاتنا الخمسة بس. وممكن نبص عليها تاني لو الـ funding رجع لمستويات زي 2021.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["crypto-carry-bis-2023", "perpetual-futures-2024", "carry-shrank", "funding-carry-result-2026"],
  },
  {
    slug: "idea-strongest-coins",
    kind: "IDEA",
    ideaStatus: "FAILED",
    title: "3. Hold the strongest coins of the last three weeks",
    titleAr: "3. الاحتفاظ بأقوى العملات في آخر 3 أسابيع",
    summary:
      "Failed study 7: every Sunday, hold the 4 strongest of 20 Spot coins while they rise. It made 318% from 2021 to 2024 but lost 52% from December 2024 to December 2026 at double costs, and 30% even without costs. A calmer version lost 24%. Why it might have earned: attention may move slowly from coin to coin.",
    summaryAr:
      "فشلت في الدراسة السابعة: كل يوم حد نمسك أقوى 4 من 20 عملة Spot طول ما هي طالعة. كسبت 318% من 2021 لـ 2024، لكن خسرت 52% من ديسمبر 2024 لديسمبر 2026 بضعف التكلفة، و30% حتى من غير تكلفة. والنسخة الأهدى خسرت 24%. ليه كان ممكن تكسب: اهتمام الناس ممكن يتنقل ببطء من عملة للتانية.",
    limits: "Long only, so it mostly follows the market. Study 8 tested a version that also sells the weakest coins (idea-long-short-momentum).",
    limitsAr: "شراء بس، فهي ماشية مع السوق في الأغلب. الدراسة التامنة اختبرت نسخة بتبيع الأضعف كمان (idea-long-short-momentum).",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: [
      "common-risk-factors-2019",
      "realistic-momentum-han",
      "momentum-crashes-2025",
      "trend-factor-revisited-2026",
      "weekly-momentum-result-2026",
    ],
  },
  {
    slug: "idea-long-short-momentum",
    kind: "IDEA",
    ideaStatus: "POSTPONED",
    title: "3b. Buy the strongest coins and sell the weakest on Futures",
    titleAr: "3b. شراء أقوى العملات وبيع أضعفها في Futures",
    summary:
      "Study 8 was unclear: every Sunday, buy the 4 strongest and sell the 4 weakest of 20 Futures coins by their 21-day return. It earned 56% from 2021 to 2024 and 12% in the two years after, at double costs, and moved little with Bitcoin, but too unevenly to pass. Why it may earn: a fall of the whole market moves both sides, so what is left is the gap between strong and weak coins, and weak coins often have buyers who pay funding.",
    summaryAr:
      "الدراسة التامنة كانت غير واضحة: كل يوم حد نشتري أقوى 4 ونبيع أضعف 4 من 20 عملة Futures حسب عائد آخر 21 يوم. كسبت 56% من 2021 لـ 2024 و12% في السنتين اللي بعدهم بضعف التكلفة، وحركتها قليلة الارتباط بالبيتكوين، بس مش بثبات يكفي للنجاح. ليه ممكن تكسب: لو السوق كله نزل الجهتين بيتأثروا، فاللي بيفضل هو الفرق بين القوي والضعيف، والعملات الضعيفة غالبًا ليها مشترين بيدفعوا funding.",
    limits:
      "Neighbouring settings and resampled histories failed. A new test needs rules fixed first, perhaps a stop that waits a week before reopening, and months after 10 December 2026.",
    limitsAr:
      "الإعدادات القريبة والتواريخ المعاد سحبها فشلوا. أي اختبار جديد محتاج قواعد متثبتة الأول، يمكن بوقف ما يرجعش يفتح غير بعد أسبوع، وشهور بعد 10 ديسمبر 2026.",
    evidence: "MIXED",
    reading: "OWN_WORK",
    basedOn: ["common-risk-factors-2019", "momentum-crashes-2025", "long-short-result-2026"],
  },
  {
    slug: "idea-time-of-day",
    kind: "IDEA",
    ideaStatus: "POSTPONED",
    title: "4. Trade at certain hours or days",
    titleAr: "4. التداول في ساعات أو أيام معينة",
    summary:
      "Buy and sell at fixed hours that did well before. The study we found saw such hours, but they did not last.",
    summaryAr: "نشتري ونبيع في ساعات ثابتة كانت كويسة قبل كده. الدراسة اللي لقيناها شافت ساعات زي دي، بس ما استمرتش.",
    limits: "No good reason why it should continue, and daily trades cost a lot. Not worth a test now.",
    limitsAr: "مفيش سبب قوي يخليها تستمر، والتداول كل يوم تكلفته عالية. ما تستاهلش اختبار دلوقتي.",
    evidence: "WEAK",
    reading: "ABSTRACT",
    basedOn: ["bitcoin-time-of-day-2019", "costs-decide"],
  },
  {
    slug: "idea-pairs-reversion",
    kind: "IDEA",
    ideaStatus: "POSTPONED",
    title: "5. Trade the gap between two related coins",
    titleAr: "5. التداول على الفرق بين عملتين مرتبطتين",
    summary:
      "When two coins that move together drift apart, buy the cheaper one and sell the other on Futures, then close when the gap shrinks or too much time passes. Why it may earn: a sudden large order can push one coin away for a short while. It would be a different source of profit from trends.",
    summaryAr:
      "لما عملتين بيتحركوا مع بعض يبعدوا عن بعض، نشتري الأرخص ونبيع التانية في Futures، ونقفل لما الفرق يقل أو الوقت يطول. ليه ممكن تكسب: أمر كبير مفاجئ ممكن يبعّد عملة عن التانية لفترة قصيرة. وده مصدر ربح مختلف عن الاتجاه.",
    limits:
      "The evidence points to fast trading, where costs hurt most, and the best published result leaned on payments for limit orders. Two coins can also stay apart for good. Our engine cannot yet hold two linked positions.",
    limitsAr:
      "الدليل بيشاور على تداول سريع، وده أكتر مكان التكلفة بتوجع فيه، وأحسن نتيجة منشورة اعتمدت على مكافآت أوامر Limit. وكمان العملتين ممكن يفضلوا بعيد عن بعض للأبد. والمحرك بتاعنا لسه ما بيقدرش يمسك مركزين مربوطين ببعض.",
    evidence: "WEAK",
    reading: "MAIN_PARTS",
    basedOn: ["crypto-pairs-bitmex-2021", "crypto-pairs-2020", "chan-book-review-2013", "exit-fits-entry", "costs-decide"],
  },
  {
    slug: "idea-ema-cross",
    kind: "IDEA",
    ideaStatus: "PAPER_TRADING",
    title: "EMA cross 20/100 on 4h (running on the practice accounts)",
    titleAr: "EMA cross 20/100 على 4 ساعات (شغالة على حسابات التدريب)",
    summary:
      "Follows the trend up and down on five Futures accounts. Judge it between 10 February and 10 March 2027.",
    summaryAr: "بتمشي مع الاتجاه طالع ونازل على 5 حسابات Futures. نقيّمها بين 10 فبراير و10 مارس 2027.",
    limits: "Passing paper trading alone is not enough for real money, because its older years were unclear.",
    limitsAr: "نجاحها في التدريب لوحده مش كفاية لفلوس حقيقية، لأن نتيجتها على السنين الأقدم مش واضحة.",
    evidence: "MIXED",
    reading: "OWN_WORK",
    basedOn: ["own-studies-2026"],
  },
  {
    slug: "idea-funding-oi-signals",
    kind: "IDEA",
    ideaStatus: "FAILED",
    title: "Funding and open interest as entry signals",
    titleAr: "استخدام funding وopen interest كإشارة دخول",
    summary:
      "Trading against extreme funding, breakouts with open interest, and reversals after a flush. All six versions lost money in development.",
    summaryAr:
      "التداول عكس الـ funding المتطرف، وbreakout مع open interest، والدخول عكس الحركة بعد تصفية كبيرة. النسخ الستة كلها خسرت في فترة التطوير.",
    limits: "Only these settings on five coins were tested. A changed version needs unused data.",
    limitsAr: "اختبرنا الإعدادات دي بس على 5 عملات. وأي نسخة معدلة محتاجة بيانات جديدة.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["own-studies-2026"],
  },
];

export const RESEARCH_NOTES: readonly SaveResearchNoteInput[] = [...RESEARCH_SOURCES, ...LESSONS, ...IDEAS];
