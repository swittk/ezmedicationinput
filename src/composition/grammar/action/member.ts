import {selectedClinicalCondition} from "../directive-scope/eligibility";
import {mannerInstruction} from "../manner/meaning";
import {materialInstruction} from "../material/meaning";
import {withSelectedIndication,therapeuticInstruction} from "../indication/meaning";
import {withOccurrenceWord} from "../temporal/occurrence-adverb";
import {realizeOwnedTime} from "../temporal/owned-time";
import { selectedQuantityFreeCare } from "./care";
import { unary } from "../../kernel";
import { keyParts, memberPort, type CompositionMember } from "../../domain";
import { clinicalActionPort, actionPortKey, type ClinicalAction } from "./terms";
import type { HpsgSynsem } from "../../../hpsg/signature";

/** Publish the patient-facing clause only from the Action's own selected
 * arguments. Signed/referenced quantities remain arguments, never a new order. */
export const actionMember = unary({ id: "action.member", input: clinicalActionPort, out: memberPort,
  apply:({value:a})=>asActionMember(a) });
export function asActionMember(a:ClinicalAction):CompositionMember|undefined{
    if (a.frame.polarity || a.frame.modality || a.withholding && !a.withholding.requiresNegation || a.directive.activityForm === "nonfinite") return;
    return publishActionMember(a);
}
export function publishActionMember(a:ClinicalAction,reading?:"instruction-only"|"unmeasured-medication"):CompositionMember {
    const carried=a.carrier?.synsem;
    const frames=[a.frame];
    const valence: HpsgSynsem["valence"] = { ...carried?.valence,instructionOnlyActions:undefined,instructionActions:frames, instructionDirectives: [a.directive] };
    if (reading==="instruction-only"||reading!=="unmeasured-medication"&&selectedQuantityFreeCare(a)) valence.instructionOnlyActions = valence.instructionActions;

    // On selected nondispensing care, Manner is already an argument of the
    // original instruction. An extra standalone Manner would erase its
    // Container, Activity and action/sequence linkage during realization.
    const strength=a.selectedQuantity?.productStrength;
    if(strength&&(valence.instructions?.indexOf(strength)??-1)<0)valence.instructions=[...valence.instructions??[],strength];
    if(a.manner&&!valence.instructionOnlyActions)valence.instructions=[...valence.instructions??[],mannerInstruction(a)];
    if(a.therapeuticPurpose&&!valence.instructionOnlyActions)valence.instructions=[...valence.instructions??[],therapeuticInstruction(a)];
    if(a.selectedMaterial){
      const instruction=materialInstruction(a,!!a.amount||reading==="unmeasured-medication");
      // A selected care frame already owns all of its Site, Activity, Time
      // and Material. A separately coded local qualifier can annotate it;
      // an uncoded material frame must not replace the whole instruction.
      if(!valence.instructionOnlyActions)valence.instructions=[...valence.instructions??[],instruction];
      else if(instruction.coding)valence.instructions=[...valence.instructions??[],{...instruction,frames,text:a.frame.sourceText}];
    }
    // Permission to take a known dose is not a mandatory administration.
    // A separately selected indication below refines the same permission;
    // an unquantified instruction gets no medication PRN or supply.
    if(a.amount && a.head?.permission && !valence.instructionOnlyActions)
      valence.prn={enabled:true,sourceRange:a.head.permission.range};
    if (a.repeatAmount) valence.instructionAmounts = [{dose:a.repeatAmount.amount}];
    const head: HpsgSynsem["head"] = {...carried?.head};
    if (a.method && reading!=="instruction-only") head.method = a.method;
    if (a.route && reading!=="instruction-only") head.route = a.route;
    if (a.amount && a.attachmentClass === "administration" && !a.amount.actionBinding?.preparation) head.dose = a.amount;
    // A nondispensing instruction with no administration head already owns
    // its original Site argument. Publishing that same Site as an independent
    // medication target would fabricate a second "Use the medication" on import.
    if(a.site&&(!valence.instructionOnlyActions||head.method||head.route||head.dose))valence.site=reading==="unmeasured-medication"&&a.site.attachmentClass!=="administration"?{...a.site,attachmentClass:"administration"}:a.site;
    const retained=head.dose?.divisionInstruction;
    if(retained && !head.dose?.clinicalQuantity?.dividedDoseCount && (valence.instructions?.indexOf(retained)??-1)<0)
      valence.instructions=[...valence.instructions??[],retained];
    const b=head.dose?.actionBinding;
    const administration=head.dose && b?.frame===a.frame && a.frame.args.indexOf(b.argument)>=0
      ? {owner:a.frame,quantity:head.dose} : undefined;
    // A selected Route is an original daughter, not necessarily inside the
    // Action frame's predicate/arguments (e.g. a trailing IV after runtime).
    const frame=a.frame.span,route=head.route?.sourceRange,carriedRange=a.carrier?.sourceRange;
    const sourceRange={start:Math.min(frame.start,route?.start??frame.start,carriedRange?.start??frame.start),
      end:Math.max(frame.end,route?.end??frame.end,carriedRange?.end??frame.end)};
    const member:CompositionMember={ selectedAction:a,administration, temporalBoundary:{before:a.frame,after:a.frame}, key: actionPortKey(a), sourceRange, synsem: { head, valence, cont: carried?.cont??{} } };
    return publishSelectedActionAdjuncts(member,a,!!administration,reading==="unmeasured-medication");
}
/** A prepared amount has a distinct supplier, but its patient still owns its
 * selected standing/occurrence times and indication exactly like another action. */
export function publishSelectedActionAdjuncts(member:CompositionMember,a:ClinicalAction,administration:boolean,unmeasured=false):CompositionMember{
    const standing=(a.occurrenceWord?withOccurrenceWord(a.standingTime,a.occurrenceWord):a.standingTime)??(administration?a.activityTime:undefined);
    let timed=standing?realizeOwnedTime(member,standing,a.frame,administration||unmeasured?"administration":"procedure"):member;
    // Runtime is a dependent adjunct of this selected administration, not
    // the duration of treatment or the denominator of a freestanding rate.
    if(a.occurrenceTime&&administration)timed=realizeOwnedTime(timed,a.occurrenceTime,a.frame,"administration",
      {...timed.synsem.head.schedule,...a.occurrenceTime.schedule});
    const qualified=a.clinicalGuard&&administration?selectedClinicalCondition(timed,a.clinicalGuard):timed;
    return withSelectedIndication(qualified,a.indication);
}
