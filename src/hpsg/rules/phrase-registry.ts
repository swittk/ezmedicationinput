import type { HpsgClauseContext } from "../rule-context";
import type { HpsgNativePhraseRule } from "../signature";
import { frontedClockChoiceRule } from "./fronted-clock-choice";

type Rule = HpsgNativePhraseRule<HpsgClauseContext>;

/** The installed native phrase registry. The legacy core declarations are
 * supplied by their defining module; new families declare a rule in their own file. */
export function installedClausePhrases(core: { MARKED_ADJUNCT_RULE: Rule; UTTERANCE_RULE: Rule; UNIFY_ADJACENT: Rule;
    MAXIMUM_BOUND_PHRASE_RULE: Rule; EVENT_CONSTITUENT_PHRASE_RULE: Rule; NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE: Rule;
    SELECTED_AMOUNT_DAUGHTER_RULE: Rule; SELECTED_SCHEDULE_DAUGHTER_RULE: Rule; MEASURED_PRODUCT_SITE_RULE: Rule;
    CONDITION_FRAGMENT_RULE: Rule; CHOICE_HEADER_RULE: Rule; PARTIAL_CLAUSE_RULE: Rule }): Rule[] {
  return [core.MARKED_ADJUNCT_RULE, core.UTTERANCE_RULE, core.UNIFY_ADJACENT, core.MAXIMUM_BOUND_PHRASE_RULE,
    core.EVENT_CONSTITUENT_PHRASE_RULE, core.NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE, core.SELECTED_AMOUNT_DAUGHTER_RULE,
    core.SELECTED_SCHEDULE_DAUGHTER_RULE, core.MEASURED_PRODUCT_SITE_RULE, core.CONDITION_FRAGMENT_RULE,
    core.CHOICE_HEADER_RULE, frontedClockChoiceRule(core.UNIFY_ADJACENT, core.UTTERANCE_RULE), core.PARTIAL_CLAUSE_RULE];
}
