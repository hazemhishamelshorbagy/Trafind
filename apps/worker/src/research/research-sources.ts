/**
 * What: The papers and articles we learned from.
 * Why: Every lesson and idea can be traced to its source. Figures come from the text that
 * was really read (`reading`) and say nothing about future profit.
 */
import type { SaveResearchNoteInput } from "@trafind/database";

export const RESEARCH_SOURCES: readonly SaveResearchNoteInput[] = [
  {
    slug: "catching-crypto-trends-2025",
    kind: "SOURCE",
    title: "Catching Crypto Trends: A Tactical Approach for Bitcoin and Altcoins",
    titleAr: "اصطياد اتجاهات الكريبتو: البيتكوين والعملات التانية",
    authors: "Zarattini, Pagani, Barbon",
    year: 2025,
    url: "https://concretumgroup.com/wp-content/uploads/2026/02/Catching-Crypto-Trends.pdf",
    summary:
      "Buys when the daily close is the highest of the last 5 to 360 days, averages nine such windows, and sells below a trailing stop at the middle of the range. Long only, sized to 25% yearly volatility. January 2015 to March 2025, 0.10% cost: Sharpe 1.56 BTC, 1.51 ETH, 1.68 SOL, 1.06 BNB, 1.00 XRP. The 20 most traded coins together: 18% a year, Sharpe 1.57, largest drawdown 11%.",
    summaryAr:
      "بيشتري لما إغلاق اليوم يبقى أعلى إغلاق في آخر 5 لـ 360 يوم، وبياخد متوسط 9 فترات، وبيبيع لما السعر ينزل تحت وقف متحرك في نص النطاق. شراء بس، والحجم بيقل لما التذبذب يزيد. من يناير 2015 لمارس 2025 بتكلفة 0.10%: معدل Sharpe كان 1.56 لـ BTC و1.51 لـ ETH و1.68 لـ SOL و1.06 لـ BNB و1.00 لـ XRP. وأكتر 20 عملة تداولًا مع بعض: 18% في السنة، وأكبر هبوط 11%.",
    limits:
      "Working paper, and one author belongs to a firm that promotes such strategies. No hidden period. It includes the huge early years. The authors say the per-coin table is biased towards coins that are well known today.",
    limitsAr:
      "ورقة عمل، وواحد من المؤلفين تبع شركة بتروّج للنوع ده من الاستراتيجيات. مفيش فترة مخفية، والنتيجة فيها سنين الصعود الضخمة الأولى. والمؤلفين نفسهم بيقولوا إن جدول العملات منحاز للعملات المشهورة النهارده.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
  },
  {
    slug: "common-risk-factors-2019",
    kind: "SOURCE",
    title: "Common Risk Factors in Cryptocurrency",
    titleAr: "عوامل الخطر المشتركة في العملات الرقمية",
    authors: "Liu, Tsyvinski, Wu",
    year: 2019,
    url: "https://cowles.yale.edu/sites/default/files/2022-10/LiuTsyvinskiWu2019%20COMMON%20RISK%20FACTORS.pdf",
    summary:
      "Coins that rose most over one to four weeks beat those that rose least in the next week, 2014 to 2018. The gap was 4.2% a week among larger coins and not significant among smaller ones. Later published in the Journal of Finance (2022).",
    summaryAr:
      "العملات اللي طلعت أكتر في آخر أسبوع لأربع أسابيع كانت أحسن من الأضعف في الأسبوع اللي بعده، من 2014 لـ 2018. الفرق كان 4.2% في الأسبوع وسط العملات الأكبر، ومش مؤكد في الصغيرة. البحث اتنشر بعدها في Journal of Finance سنة 2022.",
    limits:
      "The 2019 version was read, not the published one. Data ends in 2018, returns are before trading costs, and it compares hundreds of coins, not five.",
    limitsAr:
      "قريت نسخة 2019 مش النسخة المنشورة. البيانات بتنتهي في 2018، والأرباح قبل تكلفة التداول، والمقارنة بين مئات العملات مش خمسة.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
  },
  {
    slug: "realistic-momentum-han",
    kind: "SOURCE",
    title: "Time-Series and Cross-Sectional Momentum in the Cryptocurrency Market",
    titleAr: "الزخم عبر الزمن وبين العملات في سوق الكريبتو",
    authors: "Han, Kang, Ryu",
    url: "https://acfr.aut.ac.nz/__data/assets/pdf_file/0009/918729/Time_Series_and_Cross_Sectional_Momentum_in_the_Cryptocurrency_Market_with_IA.pdf",
    summary:
      "With costs and daily price swings included, many momentum portfolios are liquidated or stop being profitable. Evidence for following a coin's own trend is strong; evidence for ranking coins against each other is weak.",
    summaryAr:
      "لما حسبوا التكلفة وحركة السعر اليومية، محافظ زخم كتير اتصفّت أو بطلت تكسب. الدليل على إن العملة بتكمّل في اتجاهها هي قوي، والدليل على ترتيب العملات ضد بعض ضعيف.",
    limits: "Only the abstract and search excerpts were read, because the site refused the full paper.",
    limitsAr: "قريت الملخص ومقتطفات من البحث بس، لأن الموقع رفض فتح البحث الكامل.",
    evidence: "MIXED",
    reading: "ABSTRACT",
  },
  {
    slug: "trend-factor-2025",
    kind: "SOURCE",
    title: "A Trend Factor for the Cross Section of Cryptocurrency Returns",
    titleAr: "عامل اتجاه لعوائد العملات الرقمية",
    authors: "Fieberg, Liedtke, Poddig, Walker, Zaremba",
    year: 2025,
    url: "https://www.cambridge.org/core/journals/journal-of-financial-and-quantitative-analysis/article/trend-factor-for-the-cross-section-of-cryptocurrency-returns/4C1509ACBA33D5DCAF0AC24379148178",
    summary:
      "Machine learning combines many price and volume indicators over more than 3,000 coins. The authors report that it predicts returns, also in large coins and after costs.",
    summaryAr:
      "تعلم آلي بيجمع مؤشرات سعر وحجم كتير على أكتر من 3,000 عملة. المؤلفين بيقولوا إنه بيتوقع العائد، حتى في العملات الكبيرة وبعد التكلفة.",
    limits: "Only the abstract was read. A 2026 check of its code found serious problems (trend-factor-revisited-2026).",
    limitsAr: "قريت الملخص بس. ومراجعة للكود في 2026 لقت فيه مشاكل كبيرة (trend-factor-revisited-2026).",
    evidence: "WEAK",
    reading: "ABSTRACT",
  },
  {
    slug: "trend-factor-revisited-2026",
    kind: "SOURCE",
    title: "The Cryptocurrency Trend Factor Revisited",
    titleAr: "مراجعة عامل الاتجاه في العملات الرقمية",
    authors: "Pang, Wang",
    year: 2026,
    url: "https://arxiv.org/pdf/2611.01951",
    summary:
      "Rechecks the 2025 trend factor and finds that its code let later data into earlier weeks, among other problems. After all corrections the weekly return falls from 4.07% to 0.05% and Sharpe from 2.08 to 0.01. Without one extreme coin, 2.66% a week and Sharpe 1.21 remain before costs.",
    summaryAr:
      "راجعوا عامل الاتجاه بتاع 2025، ولقوا مشاكل منها إن الكود دخّل بيانات متأخرة في أسابيع قبلها. بعد كل التصحيحات، العائد الأسبوعي نزل من 4.07% لـ 0.05%، وSharpe من 2.08 لـ 0.01. ومن غير عملة واحدة متطرفة، بيفضل 2.66% في الأسبوع وSharpe 1.21 قبل التكلفة.",
    limits:
      "A new preprint. Data ends in June 2022. Removing a coin after seeing the result is itself hindsight.",
    limitsAr:
      "بحث جديد على arXiv، وبياناته بتنتهي في يونيو 2022. وشيل عملة بعد ما شافوا النتيجة هو نفسه حكم بأثر رجعي.",
    evidence: "MIXED",
    reading: "MAIN_PARTS",
  },
  {
    slug: "crypto-carry-bis-2023",
    kind: "SOURCE",
    title: "Crypto carry (BIS Working Paper 1087)",
    titleAr: "عائد فرق السعر بين Spot وFutures (بنك التسويات الدولية)",
    authors: "Schmeling, Schrimpf, Todorov",
    year: 2023,
    url: "https://www.bis.org/publications/working-paper-1087-crypto-carry.pdf",
    summary:
      "The gap between futures and spot prices averaged about 10% a year from April 2019 to January 2022, because small traders pay for leverage. Buying spot and selling futures had a Sharpe of only about 0.6 on CME before costs. At 10x leverage the short leg would have been liquidated in more than half of the months. A high gap tended to be followed by price falls.",
    summaryAr:
      "متوسط الفرق بين سعر Futures وSpot كان حوالي 10% في السنة من أبريل 2019 ليناير 2022، لأن المتداولين الصغيرين بيدفعوا تمن الرافعة المالية. لكن شراء Spot وبيع Futures كان Sharpe بتاعه حوالي 0.6 بس على بورصة CME قبل التكلفة. وبرافعة 10x، جهة البيع كانت هتتصفّى في أكتر من نص الشهور. ولما الفرق كان بيكبر، غالبًا السعر كان بينزل بعدها.",
    limits:
      "Only BTC and ETH, the 2023 version, data until January 2022. It mainly studies dated futures, not the perpetual contracts Trafind uses.",
    limitsAr:
      "BTC وETH بس، ونسخة 2023، والبيانات لحد يناير 2022. وبيدرس أساسًا العقود اللي ليها تاريخ انتهاء، مش العقود الدائمة اللي Trafind بيستخدمها.",
    evidence: "GOOD",
    reading: "MAIN_PARTS",
  },
  {
    slug: "perpetual-futures-2024",
    kind: "SOURCE",
    title: "Fundamentals of Perpetual Futures",
    titleAr: "أساسيات العقود الدائمة",
    authors: "He, Manela, Ross, von Wachter",
    year: 2024,
    url: "https://arxiv.org/pdf/2212.06888v5",
    summary:
      "Trades the gap between spot and perpetual prices on Binance, 2020 to March 2024. At the paper's highest fees BTC made 6.4% a year with Sharpe 1.8, but only 0.3% in 2022 and 1.1% in 2023, after 14.8% in 2021. Most of the gain came from the two prices meeting again, not from funding.",
    summaryAr:
      "بيتاجر في الفرق بين سعر Spot والعقد الدائم على Binance، من 2020 لمارس 2024. بأعلى رسوم في البحث، BTC كسب 6.4% في السنة وSharpe كان 1.8. لكن المكسب كان 0.3% بس في 2022 و1.1% في 2023، بعد 14.8% في 2021. ومعظم المكسب جه من رجوع السعرين لبعض، مش من الـ funding.",
    limits:
      "Its highest fees (0.0675% spot, 0.0144% futures) are still below what we assume (0.10% and 0.05%, plus slippage). It sometimes needs to sell borrowed spot coins.",
    limitsAr:
      "أعلى رسوم عندهم (0.0675% في Spot و0.0144% في Futures) أقل من اللي بنحسبه (0.10% و0.05%، غير الانزلاق السعري). وساعات بيحتاج يبيع عملات Spot مستلفة.",
    evidence: "GOOD",
    reading: "MAIN_PARTS",
  },
  {
    slug: "basis-compression-2025",
    kind: "SOURCE",
    title: "The Carry Trade That Broke: How Basis Compression Triggered the Cascade",
    titleAr: "إزاي فرق السعر بين Spot وFutures ضاق في 2025",
    authors: "Amberdata (now on Kaiko)",
    year: 2025,
    url: "https://www.kaiko.com/resources/the-carry-trade-that-broke-how-basis-compression-triggered-the-cascade",
    summary:
      "The yearly gap for 30-day futures averaged about 5% in 2025, close to US Treasury bills, and was clearly attractive on 31 of 365 days.",
    summaryAr:
      "متوسط الفرق السنوي لعقود 30 يوم كان حوالي 5% في 2025، قريب من عائد أذون الخزانة الأمريكية، وكان مغري بوضوح في 31 يوم بس من 365.",
    limits: "A data vendor's article, not a study. Its dates and some of its counts contradict each other.",
    limitsAr: "مقال من شركة بيانات مش دراسة، وتواريخه وبعض أرقامه متناقضة.",
    evidence: "WEAK",
    reading: "MAIN_PARTS",
  },
  {
    slug: "momentum-crashes-2025",
    kind: "SOURCE",
    title: "Cryptocurrency momentum has (not) its moments",
    titleAr: "انهيارات استراتيجيات الزخم في الكريبتو",
    year: 2025,
    url: "https://link.springer.com/article/10.1007/s11408-025-00474-9",
    summary:
      "Buying winners and selling losers has severe crashes, and a single coin can decide the result. Holding less when volatility is high softened the crashes.",
    summaryAr:
      "شراء الأقوى وبيع الأضعف بيتعرض لانهيارات عنيفة، وعملة واحدة ممكن تحدد النتيجة كلها. تقليل الحجم وقت التذبذب العالي خفف الانهيارات.",
    limits:
      "Only search excerpts were read, because the article needs a sign-in. A related abstract says extreme risk does not really fall.",
    limitsAr:
      "قريت مقتطفات بس لأن المقال محتاج تسجيل دخول. وملخص تاني مرتبط بيه بيقول إن الخطر الشديد ما بيقلش فعلًا.",
    evidence: "MIXED",
    reading: "ABSTRACT",
  },
  {
    slug: "adaptive-trend-2026",
    kind: "SOURCE",
    title: "Systematic Trend-Following with Adaptive Portfolio Construction",
    titleAr: "تتبع اتجاه بإعدادات بتتغير كل شهر",
    authors: "Bui, Nguyen",
    year: 2026,
    url: "https://arxiv.org/pdf/2602.11708",
    summary:
      "Claims 40.5% a year and Sharpe 2.41 for 2022 to 2024 by choosing new settings and coins every month on 6h candles.",
    summaryAr:
      "بيقول إنه كسب 40.5% في السنة وSharpe 2.41 من 2022 لـ 2024، باختيار إعدادات وعملات جديدة كل شهر على شموع 6 ساعات.",
    limits:
      "Do not rely on it. With its own 4.5% risk-free rate the Sharpe ratio is 2.14, not 2.41, while the simple strategies it beats do subtract that rate. Choosing settings on a single month invites luck.",
    limitsAr:
      "ما نعتمدش عليه. بنسبة الفايدة اللي هو نفسه حاططها (4.5%)، Sharpe المفروض 2.14 مش 2.41، مع إنه خصمها من الاستراتيجيات البسيطة اللي بيقارن بيها. واختيار الإعدادات على شهر واحد بيفتح الباب للحظ.",
    evidence: "WEAK",
    reading: "MAIN_PARTS",
  },
  {
    slug: "bitcoin-time-of-day-2019",
    kind: "SOURCE",
    title: "Bitcoin time-of-day, day-of-week and month-of-year effects in returns and trading volume",
    titleAr: "تأثير الساعة واليوم والشهر على البيتكوين",
    authors: "Baur, Cahill, Godfrey, Liu",
    year: 2019,
    url: "https://research-repository.uwa.edu.au/en/publications/bitcoin-time-of-day-day-of-week-and-month-of-year-effects-in-retu/",
    summary:
      "Over 15 million observations from seven exchanges show good hours and days in some periods, but none that last.",
    summaryAr:
      "أكتر من 15 مليون ملاحظة من 7 بورصات: فيه ساعات وأيام كويسة في فترات معينة، بس مفيش حاجة منها بتستمر.",
    limits: "Only the abstract was read, and the paper is from 2019.",
    limitsAr: "قريت الملخص بس، والبحث من 2019.",
    evidence: "MIXED",
    reading: "ABSTRACT",
  },
];
