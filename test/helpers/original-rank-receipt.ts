import type { HpsgChartProvisional } from "../../src/hpsg/chart";
import type { ForestRankEnvelope } from "../../src/hpsg/constraint-forest";
import type { HpsgPhraseRule, HpsgSign } from "../../src/hpsg/signature";

/** A fixed, test-owned provisional rank declaration for a standalone forest. */
export function originalRankReceipt<Context>(
  rule: HpsgPhraseRule<Context>,
  signs: readonly HpsgSign[],
  envelope: Omit<ForestRankEnvelope<Context>, "rule" | "receipt">
): ForestRankEnvelope<Context> {
  const owner: { provisional?: HpsgChartProvisional } = {};
  const original: HpsgChartProvisional = {
    signs, fixedRankProducer: rule.id, boundsOnly: true, rankReceiptOwner: owner,
    discard() { owner.provisional = undefined; }
  };
  owner.provisional = original;
  return { rule, receipt: { original, source: owner }, ...envelope };
}
