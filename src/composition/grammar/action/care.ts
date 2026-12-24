import {AdviceArgumentRole as R} from "../../../types";
import {affirmativeProcedure,procedureWithoutSelectedDose} from "../../../hpsg/action-binding";
import type {ClinicalAction} from "./terms";

/** The selected finite head, not the absence of a medication Amount on an
 * output row, proves a care step. Dual-use verbs require a local Site or
 * an actual governed non-drug material, not an unidentified medication. */
export function selectedQuantityFreeCare(a:ClinicalAction): boolean {
  if(!affirmativeProcedure(a.frame,a.definition) || a.directive.frame!==a.frame ||
     a.directive.dependent || a.directive.activityForm==="nonfinite" || (a.definition.semanticClass==="repeat"&&!a.procedureObject) ||
     a.amount || a.repeatAmount || a.withholding && !a.withholding.requiresNegation)return false;
  if(a.procedureObject||procedureWithoutSelectedDose(a.frame,a.definition))return true;
  return !!a.site && a.site.actionOwner===a.frame && a.frame.args.some(arg=>arg.role===R.Site) ||
    a.frame.args.some(arg=>(arg.role===R.Material||arg.role===R.Substance) && !!arg.relation &&
      !arg.quantity && !arg.administrationSiteReference && !arg.medicationReferenceI18n);
}
