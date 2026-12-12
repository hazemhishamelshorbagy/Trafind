/**
 * What: Lina's alpha ledger: the record of every confirmation round's share, and the check
 * that gives a round its share or refuses it.
 * Why: Revision 5, section 6.4. Each round spends a fixed share α / R whatever its result,
 * nothing is carried forward, and the campaigns of one market never spend more than 0.10 in
 * total. The union bound over rounds is the proof; this ledger is what makes it true.
 */
import { LINA_RULES_V1, type LinaMarket } from "./lina-rules.js";

export interface AlphaSpend {
  market: LinaMarket;
  campaignId: string;
  /** 1 to R. */
  round: number;
  share: number;
}

export interface RoundRequest {
  market: LinaMarket;
  campaignId: string;
  round: number;
  /** The campaign's α and rounds, as its committed file states them. */
  campaignAlpha: number;
  rounds: number;
}

const EPSILON = 1e-12;

/**
 * The share a round may spend, or the reasons it may not run. A round runs only with its
 * share: once each, numbered 1 to R, inside the campaign's α and the market's lifetime cap.
 */
export function roundShare(ledger: readonly AlphaSpend[], request: RoundRequest, rules = LINA_RULES_V1): { share: number } | { refused: string[] } {
  const refused: string[] = [];
  const { market, campaignId, round, campaignAlpha, rounds } = request;
  if (campaignAlpha !== rules.alpha.campaign || rounds !== rules.alpha.rounds) {
    refused.push(`a campaign uses α ${rules.alpha.campaign} over ${rules.alpha.rounds} rounds`);
  }
  if (!Number.isInteger(round) || round < 1 || round > rounds) refused.push(`round must be 1 to ${rounds}`);
  const share = campaignAlpha / rounds;
  if (ledger.some((entry) => entry.campaignId === campaignId && entry.round === round)) {
    refused.push(`round ${round} of ${campaignId} has already spent its share`);
  }
  if (ledger.some((entry) => entry.campaignId === campaignId && entry.market !== market)) {
    refused.push(`${campaignId} belongs to the other market`);
  }
  const campaignSpent = ledger.filter((entry) => entry.campaignId === campaignId).reduce((sum, entry) => sum + entry.share, 0);
  if (campaignSpent + share > rules.alpha.campaign + EPSILON) {
    refused.push(`${campaignId} would spend ${(campaignSpent + share).toFixed(4)}, beyond ${rules.alpha.campaign}`);
  }
  // Lifetime: every campaign of the market counts at its full α once it has spent anything.
  const campaigns = new Set(ledger.filter((entry) => entry.market === market).map((entry) => entry.campaignId));
  campaigns.add(campaignId);
  const committed = campaigns.size * rules.alpha.campaign;
  if (committed > rules.alpha.lifetimePerMarket + EPSILON) {
    refused.push(`${market} would commit ${committed.toFixed(4)} of α over its lifetime, beyond ${rules.alpha.lifetimePerMarket}`);
  }
  return refused.length ? { refused } : { share };
}

/** Records the round's share; throws when the round may not run. */
export function spendRound(ledger: readonly AlphaSpend[], request: RoundRequest, rules = LINA_RULES_V1): AlphaSpend[] {
  const result = roundShare(ledger, request, rules);
  if ("refused" in result) throw new Error(`Alpha refused:\n- ${result.refused.join("\n- ")}`);
  return [...ledger, { market: request.market, campaignId: request.campaignId, round: request.round, share: result.share }];
}
