import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame } from "./types";
import { getQuantityDurationUnit } from "./unit-lexicon";

/** A selected positive Action supplies its exact non-dose phase length.
 * Its local frequency never gives the medication a recurrence. */
export function statedProcedurePhaseDuration(actions: readonly AdviceFrame[] | undefined) {
  if (actions?.length !== 1) return undefined;
  const action = actions[0];
  if (action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate || action.modality) return undefined;
  let selected: NonNullable<AdviceFrame["args"][number]["quantity"]> | undefined;
  for (const arg of action.args) {
    if (arg.role !== AdviceArgumentRole.Duration) continue;
    const value = arg.quantity;
    if (selected || arg.relation !== AdviceRelation.For || !value?.value || value.value <= 0 ||
        !Number.isFinite(value.value) || value.range || value.comparator || !getQuantityDurationUnit(value)) return undefined;
    selected = value;
  }
  return selected;
}
