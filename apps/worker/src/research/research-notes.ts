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
    title: "Our three studies: 1 of 12 candidates passed, then proved unsteady",
    titleAr: "دراساتنا التلاتة: واحدة من 12 نجحت، وبعدها طلعت مش ثابتة",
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
    slug: "own-trend-beats-ranking",
    kind: "LESSON",
    title: "A coin's own trend is better supported than ranking coins",
    titleAr: "اتجاه العملة نفسها دليله أقوى من ترتيب العملات",
    summary:
      "What we read supports following each coin's own trend more than buying the strongest and selling the weakest coins.",
    summaryAr: "اللي قريناه بيدعم إننا نمشي مع اتجاه كل عملة لوحدها، أكتر من إننا نشتري الأقوى ونبيع الأضعف.",
    limits: "Our own trend strategy made only about 2.6% a year on 2021 to 2024.",
    limitsAr: "استراتيجية الاتجاه بتاعتنا كسبت حوالي 2.6% في السنة بس على 2021–2024.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["realistic-momentum-han", "catching-crypto-trends-2025", "common-risk-factors-2019", "own-studies-2026"],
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
      "The trend paper ends in March 2025, and we have only tested five coins. Other coins from 20 March 2025 onwards are therefore new to the paper and to us. They must be chosen by their trading volume before that day, including coins that were delisted later.",
    summaryAr:
      "بحث الاتجاه بينتهي في مارس 2025، وإحنا اختبرنا 5 عملات بس. يعني عملات تانية من 20 مارس 2025 وبعدها جديدة على البحث وعلينا. لازم نختارها بحجم تداولها قبل اليوم ده، ومنها العملات اللي اتشالت من البورصة بعد كده.",
    limits:
      "Coins move together, so these months are not fully independent of the ones we saw. About 21 months is short.",
    limitsAr: "العملات بتتحرك مع بعض، فالشهور دي مش مستقلة تمامًا عن اللي شفناه. وحوالي 21 شهر مدة قصيرة.",
    evidence: "GOOD",
    reading: "OWN_WORK",
    basedOn: ["catching-crypto-trends-2025", "own-studies-2026"],
  },
];

const IDEAS: readonly SaveResearchNoteInput[] = [
  {
    slug: "idea-trend-ensemble",
    kind: "IDEA",
    ideaStatus: "PROPOSED",
    title: "1. Long-only trend ensemble on daily candles",
    titleAr: "1. مجموعة اتجاهات، شراء بس، على شموع يومية",
    summary:
      "Use the paper's rules unchanged on about 20 other coins from 20 March 2025. Why it may earn: people react slowly and then follow the crowd, so strong moves can continue. Nine windows avoid betting on one lucky setting, and daily decisions keep costs low.",
    summaryAr:
      "نستخدم قواعد البحث زي ما هي على حوالي 20 عملة تانية من 20 مارس 2025. ليه ممكن تكسب: الناس بتتأخر في رد فعلها وبعدين تمشي ورا بعض، فالحركة القوية ممكن تكمّل. و9 فترات بدل رقم واحد بتقلل الاعتماد على الحظ، والقرار اليومي بيقلل التكلفة.",
    limits:
      "Close to the strategy we already run, and our single breakouts did not pass. It earns little when the market falls. The engine needs positions that can be partly opened and closed.",
    limitsAr:
      "قريبة من الاستراتيجية الشغالة عندنا، وأفكار الـ breakout المنفردة ما نجحتش قبل كده. مكسبها قليل لما السوق ينزل. والمحرك محتاج يدعم فتح وقفل جزء من المركز.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["catching-crypto-trends-2025", "own-trend-beats-ranking", "costs-decide", "clean-test-data"],
  },
  {
    slug: "idea-funding-carry",
    kind: "IDEA",
    ideaStatus: "PROPOSED",
    title: "2. Buy spot, sell futures, and collect funding",
    titleAr: "2. شراء Spot وبيع Futures وتحصيل الـ funding",
    summary:
      "Hold equal amounts on both sides, so the price direction hardly matters, and only while funding is high enough to pay the costs. Why it may earn: traders who want leverage pay for it. It would be a different source of profit from trends.",
    summaryAr:
      "نمسك نفس الكمية في الجهتين، فاتجاه السعر تقريبًا ما يفرقش، وبس لما الـ funding يكفي التكلفة. ليه ممكن تكسب: اللي عايز رافعة مالية بيدفع تمنها. وده مصدر ربح مختلف عن الاتجاه.",
    limits:
      "The reward shrank after 2021, and our fees are higher than in the papers. A sharp rise can liquidate the futures side. The engine handles one side only today.",
    limitsAr:
      "العائد قل بعد 2021، ورسومنا أعلى من الأبحاث. وطلوع حاد ممكن يصفّي جهة Futures. والمحرك النهارده بيتعامل مع جهة واحدة بس.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
    basedOn: ["crypto-carry-bis-2023", "perpetual-futures-2024", "basis-compression-2025", "carry-shrank"],
  },
  {
    slug: "idea-strongest-coins",
    kind: "IDEA",
    ideaStatus: "POSTPONED",
    title: "3. Hold the strongest coins of the last three weeks",
    titleAr: "3. الاحتفاظ بأقوى العملات في آخر 3 أسابيع",
    summary:
      "Every week hold the few coins that rose most, only while they are rising themselves. Why it may earn: attention may move slowly from coin to coin.",
    summaryAr:
      "كل أسبوع نمسك كام عملة طلعت أكتر، وبس وهي نفسها طالعة. ليه ممكن تكسب: اهتمام الناس ممكن يتنقل ببطء من عملة للتانية.",
    limits: "Evidence is contested, crashes are severe, and five coins are far too few. Wait for the data of idea 1.",
    limitsAr: "الدليل عليه خلاف، والانهيارات عنيفة، و5 عملات قليل جدًا. نستنى بيانات الفكرة الأولى.",
    evidence: "WEAK",
    reading: "MAIN_PARTS",
    basedOn: [
      "common-risk-factors-2019",
      "realistic-momentum-han",
      "momentum-crashes-2025",
      "trend-factor-revisited-2026",
    ],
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
