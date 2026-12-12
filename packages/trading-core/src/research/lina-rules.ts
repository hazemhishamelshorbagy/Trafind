/**
 * What: Lina's research rules (v1, superseded, and v2 in force), and the check every campaign
 * file must pass.
 * Why: Behaviour discovery spends a fixed error budget. Its numbers are fixed here, before any
 * campaign starts, so a campaign cannot choose them after seeing results. The approved design
 * is docs/lina-behaviour-discovery.md (Revision 5).
 */

export type LinaMarket = "SPOT" | "FUTURES";

export const LINA_RULES_V1 = Object.freeze({
  version: "lina-rules-v1",
  alpha: Object.freeze({
    /** Family-wise error of one campaign's confirmation rounds. */
    campaign: 0.05,
    /** Rounds per campaign; each spends alpha / rounds whatever its result. */
    rounds: 4,
    /** Sum of the alpha of every campaign of one market, ever. */
    lifetimePerMarket: 0.1,
  }),
  screen: Object.freeze({
    /** Discovery screening level S, split over the campaign's batches. */
    level: 0.2,
    batches: 8,
    maxBatchSize: 12,
    /** Share of simulated null campaigns allowed to produce a lead, and its upper bound. */
    nullPassageTarget: 0.2,
    nullPassageUpperBound: 0.25,
  }),
  discovery: Object.freeze({
    start: "2021-01-01",
    end: "2026-12-10",
    /** Event-days a hypothesis needs on its discovery portion. */
    minEventDays: 100,
    portions: 2,
    retriesPerRoot: 1,
  }),
  confirmation: Object.freeze({
    /** Days at the start of a slice that only feed inputs: no event may enter there. */
    embargoDays: 20,
    sliceMonths: 6,
    minEventDaysPerSlice: 40,
    /** Lina's deflated Sharpe filter, DSR* with the sqrt(2 ln N) bound. */
    deflatedSharpeMin: 0.95,
    bootstrapBlockDays: 20,
    bootstrapSamples: 10_000,
  }),
  directions: Object.freeze({
    closeAfterHypotheses: 24,
    closeAfterBatchesWithoutLead: 2,
    /** Lina may close a direction; only the user reopens one. */
    reopenedBy: "USER" as const,
  }),
  trials: Object.freeze({
    /** An INCOMPLETE historical study counts this many times its listed candidates. */
    incompleteStudyMultiplier: 4,
    /** The trial counts at which DSR* is always reported, as multiples of N. */
    sensitivity: Object.freeze([1, 2, 10]),
  }),
  exposure: Object.freeze({
    /** One registry unit: a market, a symbol and a UTC day. */
    unit: "market-symbol-day" as const,
    /** Only stored, auditable records change the registry; the rest is a stated risk. */
    recordedOnly: true,
  }),
  /**
   * H1 ends 2020-09-14: studies 6 and 7 read Spot warm-up candles from 2020-09-15 (C0 check;
   * the user decided this on 2026-12-12).
   */
  holdouts: Object.freeze([
    Object.freeze({ id: "H1", market: "SPOT" as LinaMarket, start: "2018-01-01", end: "2020-09-14", kind: "RETROSPECTIVE" as const }),
    Object.freeze({ id: "H2", market: "SPOT" as LinaMarket, start: "2026-12-11", end: null, kind: "PROSPECTIVE" as const }),
    Object.freeze({ id: "H3", market: "FUTURES" as LinaMarket, start: "2027-06-15", end: null, kind: "PROSPECTIVE" as const }),
  ]),
});

/**
 * Rules v2 (2026-12-12, approved by the user after the C1b calibration of v1): v1 with
 * - Leg 1 on z clipped to ±k, k = 3 × the member's discovery spread of z, fixed in the round
 *   file: v1's cap λ ≤ 1/(2b) left Leg 1 no power (no planted edge was ever confirmed);
 * - the per-batch screen level chosen by calibration (blocking issue B7) instead of S / K;
 * - bootstrap uniformity reported, not a pass rule: daily excess returns are too skewed for any
 *   approximate test tried; the screen is judged end to end on real data instead.
 * No campaign or hypothesis was ever registered under v1.
 */
export const LINA_RULES_V2 = Object.freeze({
  ...LINA_RULES_V1,
  version: "lina-rules-v2",
  screen: Object.freeze({
    ...LINA_RULES_V1.screen,
    /** Holm level of one batch, from the tuning run of the calibration (B7). */
    batchLevel: 0.015,
  }),
  leg1: Object.freeze({
    betting: "half-kelly-clipped-v1" as const,
    /** z is clipped to ±k with k = clipSpreads × the standard deviation of discovery z. */
    clipSpreads: 3,
    seedWeight: 20,
  }),
});

/**
 * Rules v3, approved by the user on 2026-12-12 after the C2 calibration. Only the per-batch
 * screen level changes: with each root measured on its portion A (section 7), v2's 0.015 let the
 * factor model's null campaigns through with an upper bound of 25.2% (rule 25%), and the tuning
 * run on the split chose 0.0125. Fixed before the final run on fresh seeds.
 * No campaign or hypothesis was ever registered under v2.
 */
export const LINA_RULES_V3 = Object.freeze({
  ...LINA_RULES_V2,
  version: "lina-rules-v3",
  screen: Object.freeze({
    ...LINA_RULES_V2.screen,
    /** Holm level of one batch, from the tuning run of the C2 calibration (B7). */
    batchLevel: 0.0125,
  }),
});

/** The rules in force. */
export const LINA_RULES = LINA_RULES_V3;
export type LinaRules = typeof LINA_RULES_V3;

/** What a campaign file holds. It is committed, and approved by the user, before its first registration. */
export interface CampaignFile {
  /** "c-spot-1", "c-futures-1", ... */
  id: string;
  market: LinaMarket;
  rulesVersion: string;
  alpha: number;
  rounds: number;
  screenLevel: number;
  /** Holm level of one discovery batch. */
  batchLevel: number;
  batches: number;
  maxBatchSize: number;
  /** Compute limits, set by the user; raising one never changes the numbers above. */
  limits: { trials: number; executions: number; runtimeMinutes: number; dataRequests: number };
  /** ISO date of the user's approval. */
  approvedOn: string;
}

/** Earlier campaigns of any market, as far as the lifetime alpha cap needs them. */
export interface CampaignAlpha {
  id: string;
  market: LinaMarket;
  alpha: number;
}

const EPSILON = 1e-12;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Alpha one round of this campaign may spend. */
export function roundAlphaShare(campaign: Pick<CampaignFile, "alpha" | "rounds">): number {
  return campaign.alpha / campaign.rounds;
}

/** Alpha of a market already taken by earlier campaigns. */
export function lifetimeAlphaSpent(market: LinaMarket, earlier: readonly CampaignAlpha[]): number {
  return earlier.filter((campaign) => campaign.market === market).reduce((sum, campaign) => sum + campaign.alpha, 0);
}

/**
 * Every reason this campaign file may not start, or none. It must use the rules' numbers
 * unchanged, and its alpha must fit in what its market has left of the lifetime cap.
 */
export function validateCampaign(
  campaign: CampaignFile,
  earlier: readonly CampaignAlpha[],
  rules: LinaRules = LINA_RULES,
): string[] {
  const errors: string[] = [];
  const prefix = campaign.market === "SPOT" ? "c-spot-" : "c-futures-";
  if (!new RegExp(`^${prefix}\\d+$`).test(campaign.id)) {
    errors.push(`id must look like ${prefix}<number>`);
  }
  if (campaign.market !== "SPOT" && campaign.market !== "FUTURES") {
    errors.push("market must be SPOT or FUTURES");
  }
  if (campaign.rulesVersion !== rules.version) {
    errors.push(`rulesVersion must be ${rules.version}`);
  }
  const fixed: [keyof CampaignFile, number][] = [
    ["alpha", rules.alpha.campaign],
    ["rounds", rules.alpha.rounds],
    ["screenLevel", rules.screen.level],
    ["batchLevel", rules.screen.batchLevel],
    ["batches", rules.screen.batches],
    ["maxBatchSize", rules.screen.maxBatchSize],
  ];
  for (const [field, value] of fixed) {
    if (campaign[field] !== value) {
      errors.push(`${field} must be ${value} under ${rules.version}`);
    }
  }
  for (const [name, limit] of Object.entries(campaign.limits ?? {})) {
    if (!Number.isInteger(limit) || limit < 0) {
      errors.push(`limits.${name} must be a whole number, 0 or more`);
    }
  }
  for (const name of ["trials", "executions", "runtimeMinutes", "dataRequests"]) {
    if (!(name in (campaign.limits ?? {}))) {
      errors.push(`limits.${name} is missing`);
    }
  }
  if (!DATE.test(campaign.approvedOn ?? "")) {
    errors.push("approvedOn must be a YYYY-MM-DD date");
  }
  if (earlier.some((other) => other.id === campaign.id)) {
    errors.push(`campaign ${campaign.id} already exists`);
  }
  const spent = lifetimeAlphaSpent(campaign.market, earlier.filter((other) => other.id !== campaign.id));
  if (spent + campaign.alpha > rules.alpha.lifetimePerMarket + EPSILON) {
    errors.push(
      `${campaign.market} has ${(rules.alpha.lifetimePerMarket - spent).toFixed(4)} lifetime alpha left; this campaign needs ${campaign.alpha}`,
    );
  }
  return errors;
}
