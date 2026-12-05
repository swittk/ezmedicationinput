import { AdviceArgumentRole, type AdviceFrame } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";

/** Decode the older independent input form whose relation lives on the frame.
 * New grammar output selects each governed argument directly. This boundary
 * retains old plain-data inputs without making a locale choose their meaning. */
export function importLegacyInstructionRelations(frame: AdviceFrame): AdviceFrame {
  const relation = frame.relation;
  if (!relation || !relationHasSemanticClass(relation, "locative")) return frame;
  let site = -1, directObject = false, temporal = false, unboundTemporal = false;
  for (let index = 0; index < frame.args.length; index++) {
    const argument = frame.args[index];
    if (site < 0 && argument.role === AdviceArgumentRole.Site && !argument.relation) site = index;
    if ((argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Object) &&
        !argument.relation) directObject = true;
    if ((argument.role === AdviceArgumentRole.Time && relationHasGrammarFeature(relation, "timeComplement") ||
        argument.role === AdviceArgumentRole.Activity && relationHasGrammarFeature(relation, "rinseTimeComplement")) &&
        (!argument.relation || argument.relation === relation)) {
      temporal = true;
      if (!argument.relation) unboundTemporal = true;
    }
  }
  if (site < 0 || unboundTemporal || temporal && !directObject) return frame;
  const args = frame.args.slice();
  args[site] = { ...args[site], relation };
  return { ...frame, args };
}
