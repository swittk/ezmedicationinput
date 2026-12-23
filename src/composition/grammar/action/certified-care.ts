import {offerInstruction} from "../procedure/certified-sequence";
import {boundedPort,deriveUnary,fromLeft,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {CompositionMember} from "../../domain";
import {actionSlots,ownerOccurrence} from "./certified-ports";
import {publishMember} from "../program/completion";
import {publishActionMember} from "./member";
/** A nondispensing authored care action exposes the exact positive owner, not
 * the absence of a dose on a rendered row. Dual-use heads require their own
 * already selected local complement before offering this reading. */
export const positiveCareMember=boundedPort<{owner:object},CompositionMember>("action.positive-care",{owner:ownerOccurrence});
export const originalCareMember=boundedPort<{owner:object},CompositionMember>("action.original-care",{owner:ownerOccurrence});
const undosed=[is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"namedMedication"),false)];
export const certifiedCareRules=[
 deriveUnary({id:"action.complete-nondosing-material-direction",input:actionSlots,out:originalCareMember,requires:[...undosed,is(slot(actionSlots,"explicitRoute"),false),isOneOf(slot(actionSlots,"material"),"dietary","accompaniment")],
  assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,h)=>publishActionMember(h.value,"material-instruction")}),
 ...(["care","requires-local-complement"] as const).map(kind=>deriveUnary({
  id:"action.complete-care/"+kind,input:actionSlots,out:originalCareMember,
  requires:[...undosed,is(slot(actionSlots,"guard"),kind),
    ...(kind==="care"?[]:[is(slot(actionSlots,"selectedSite"),true),isOneOf(slot(actionSlots,"siteSlot"),"direct","med-site","locative")])],
  assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)})),
 deriveUnary({id:"action.publish-local-care",input:originalCareMember,out:positiveCareMember,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 offerInstruction(positiveCareMember,undefined,true),publishMember(positiveCareMember)
];
