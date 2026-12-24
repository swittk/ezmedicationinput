import {roleEquations} from "../temporal/role-layout";
import {fromLeft,fromRight,literal,eitherFlag} from "../../bounded";
import {headLayout,openHeadLayout,actionLayout} from "./certified-ports";
/** Identity equations come from the one installed live layout. A new
 * independent argument refines its own field; no old selector must learn
 * about or reconstruct every other slot. Nothing inspects deferred payloads. */
function preserve<T extends object>(layout:T,from:typeof fromLeft){
 const out={} as {[K in keyof T]:ReturnType<typeof fromLeft>};for(const k in layout)out[k]=from(k);return out;
}
export const forwardHead=(from=fromLeft)=>preserve(headLayout,from);
export const forwardOpenHead=(from=fromLeft)=>preserve(openHeadLayout,from);
export const forwardValenceHead=(from=fromLeft)=>({...forwardOpenHead(from),procedureObject:from("procedureObject")});
// A further complement on the right closes the immediate per-target count slot.
export const forwardSlots=(from=fromLeft)=>({...preserve(actionLayout,from),
 temporalFringe:from===fromLeft?from("selectedTime"):from("temporalFringe"),
 targetCountEligible:from===fromRight?from("targetCountEligible"):literal(false)});

/** Fresh Action occurrences start with the same unsatisfied arguments,
 * whether the predicate itself was lexical or already selected a finding. */
export const freshActionSlots=(source=fromLeft)=>({...forwardOpenHead(source),sharedPositions:literal(false),prescribedUnit:literal(null),prescribedSite:literal(null),...roleEquations(()=>literal(false)),directiveMode:literal("plain"),selectedOccurrenceWord:literal(false),temporalFringe:literal(false),selectedRuntime:literal(false),singularImmediate:literal(false),ocularPermit:literal(true),suppliedOcularPermit:literal(true),selectedPurpose:literal(false),selectedManner:literal(false),selectedActivity:literal(false),medicationTheme:literal("empty"),selectedMaterial:literal(false),selectedGuard:literal(false),selectedIndication:literal(false),selectedTime:literal(false),targetCountEligible:literal(false),selectedSite:literal(false),selectedAmount:literal(false),explicitRoute:literal(false),basis:literal("none")});

export const openValenceSlots=(source=fromLeft)=>({...freshActionSlots(source),directiveMode:source("directiveMode")});

export const identicalSlots=(from=fromLeft)=>preserve(actionLayout,from);

/** An original clinical guard and an explicit indication are independent
 * valences; either prevents an unconditional downstream dose reference. */
export const qualifiedAction=eitherFlag(0,"selectedGuard","selectedIndication");
