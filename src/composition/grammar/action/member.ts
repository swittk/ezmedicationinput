import { unary } from "../../kernel";
import { memberPort, type CompositionMember } from "../../domain";
import { clinicalActionPort, actionPortKey } from "./index";
import type { HpsgSynsem } from "../../../hpsg/signature";

/** Publish the patient-facing clause only from the Action's own selected
 * arguments. Signed/referenced quantities remain arguments, never a new order. */
export const actionMember = unary({ id: "action.member", input: clinicalActionPort, out: memberPort,
  apply({value: a}): CompositionMember | undefined {
    if (a.frame.polarity || a.frame.modality || a.withholding && !a.withholding.requiresNegation || a.directive.activityForm === "nonfinite") return;
    const valence: HpsgSynsem["valence"] = { instructionActions: [a.frame], instructionDirectives: [a.directive] };
    if (a.site) valence.site = a.site;
    if (a.repeatAmount) valence.instructionAmounts = [{dose:a.repeatAmount.amount}];
    const head: HpsgSynsem["head"] = {};
    if (a.method) head.method = a.method;
    if (a.route) head.route = a.route;
    if (a.amount && a.attachmentClass === "administration" && !a.amount.actionBinding?.preparation) head.dose = a.amount;
    return { key: actionPortKey(a), sourceRange: a.frame.span, synsem: { head, valence, cont: {} } };
  } });
