import {boundedPort,deriveBinary,deriveUnary,oneOf,literal,fromLeft,fromRight,slot} from "../../bounded";
import type {CompositionProgram,CompositionMember,ControlMarker} from "../../domain";
import type {GrammarFamily} from "../../family";
import {is,isOneOf,uninterpretedInterval,type Port,type Unary,type Selected} from "../../kernel";
import type {Token} from "../../../parser-state";
import {clinicalSourceRegion} from "./source-region";
import {connectivePort} from "./markers";
import {appendAtPhase} from "./sequence";
import {independentBlocks} from "./independent";
import {punctuationRules,punctuationSources} from "./terminal";
export {hardBoundaryPort} from "./terminal";

type Sealed = Record<never,never>;
// No hidden clinical owner or list is readable from a completed phrase.
// Families with a complete local course may return that same deferred term.
export type PositiveTail="immediate"|"single"|"group"|"qualified";
type Tail={readonly tail:PositiveTail|"nonpositive"};
const tail={tail:oneOf("nonpositive","immediate","single","group","qualified")},positiveTail={tail:oneOf("immediate","single","group","qualified")};
export const completeCourse = boundedPort<Tail,CompositionProgram>("program.complete-course",tail);
/** A sealed local regimen, whether a single real administration or a completed
 * coordinated group. A surrounding sequence never picks one of its branches. */
export const positiveLocalTerm=boundedPort<{tail:PositiveTail},CompositionProgram>("program.positive-local-term",positiveTail);
export const positiveMeasuredTerm=boundedPort<{singularImmediate:boolean;qualified:boolean;plural:boolean},CompositionProgram>("program.selected-positive-administration",{singularImmediate:oneOf(false,true),qualified:oneOf(false,true),plural:oneOf(false,true)});
/** A measured prescription with a genuinely selected unresolved modifier.
 * It preserves the authored recipient but cannot supply an executable regimen
 * or a new antecedent. The ordinary chart prefers any fully interpreted arm. */
export const provisionalPrescription=uninterpretedInterval(boundedPort<{},CompositionProgram>("program.provisional-prescription",{}));
type MarkedReview={marker:ControlMarker;group:CompositionProgram};
// Only a genuinely unresolved operand opens these two orientations. No
// extra states, row pairs or branches are created for ordinary conjunctions.
const reviewWithFollowingAnd=boundedPort<{},MarkedReview>("program.provisional-before-conjunction",{});
const andWithReview=boundedPort<{},MarkedReview>("program.provisional-after-conjunction",{});
export const completedUtterance = boundedPort<Sealed,CompositionProgram>("program.utterance",{});
export const courseBody = boundedPort<Tail,CompositionProgram>("program.body",tail);
// A local Now is not a proof of the original order instant after an
// earlier stage. Preserve actual selected members unchanged; only remove
// the authority to position a later event from the order's clock.
export const noninitialPositive=boundedPort<{tail:Exclude<PositiveTail,"immediate">},CompositionProgram>("program.noninitial-positive-term",{tail:oneOf("single","group","qualified")});
export const pendingProgramBoundary = boundedPort<Sealed,{previous:CompositionProgram;marker:Token}>("program.boundary",{});

/** A typed output bridge for any registered family that has already selected
 * a complete clinical member. It may not examine its deferred semantics. */
export function selectedMember(m:Pick<Selected<CompositionMember>,"value"|"start"|"end">):CompositionProgram {
  const v=m.value;
  return {key:v.key,members:[v.tokenSpans?v:{...v,tokenSpans:[{start:m.start,end:m.end}]}],links:[]};
}
export type MemberRequirements<I extends object>=Unary<I,{},CompositionMember,CompositionProgram>["requires"];
export function publishMember<I extends object>(input:Port<I,CompositionMember>,requires?:MemberRequirements<I>){
  return deriveUnary({id:"program.publish/"+input.id,input,out:completeCourse,requires,assign:{tail:literal("nonpositive")},
    selectedInputs:"left",realize:(_facet,m)=>selectedMember(m)});
}

/** This connection is installed by a producer that has positively proved
 * an original measured administration. No late action/row inspection. */
export function publishMeasuredMember<I extends object>(input:Port<I,CompositionMember>,qualified:ReturnType<typeof literal>,requires?:MemberRequirements<I>,singularImmediate=literal(false)){
  return deriveUnary({id:"program.selected-measured/"+input.id,input,out:positiveMeasuredTerm,requires,assign:{qualified,singularImmediate,plural:literal(false)},
    selectedInputs:"left",realize:(_facet,m)=>selectedMember(m)});
}
function compose(left:CompositionProgram,marker:ControlMarker,right:CompositionProgram){
  return appendAtPhase(left,right,{kind:"coordination",sourceRange:marker.sourceRange},marker.key,false);
}
export const completionGrammar:GrammarFamily={
  lexicalPorts:punctuationSources,
  phraseRules:[...punctuationRules,
    deriveUnary({id:"program.publish-provisional",input:provisionalPrescription,out:completeCourse,fromRegion:clinicalSourceRegion.through,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,p)=>p.value}),
    deriveBinary({id:"program.mark-conjoined-provisional",left:connectivePort,right:provisionalPrescription,out:andWithReview,fromRegion:clinicalSourceRegion.suffix,leftRequires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"both",realize:(_f,c,p)=>({marker:c.value,group:p.value})}),
    deriveBinary({id:"program.mark-provisional-conjunct",left:provisionalPrescription,right:connectivePort,out:reviewWithFollowingAnd,fromRegion:clinicalSourceRegion.prefix,rightRequires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"both",realize:(_f,p,c)=>({marker:c.value,group:p.value})}),
    deriveBinary({id:"program.retain-conjoined-provisional",left:positiveLocalTerm,right:andWithReview,out:completeCourse,fromRegion:clinicalSourceRegion.through,assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,l,r)=>compose(l.value,r.value.marker,r.value.group)}),
    deriveBinary({id:"program.retain-provisional-conjunct",left:reviewWithFollowingAnd,right:noninitialPositive,out:completeCourse,fromRegion:clinicalSourceRegion.through,assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(_f,l,r)=>compose(l.value.group,l.value.marker,r.value)}),
    ...([false,true] as const).map(qualified=>deriveUnary({id:qualified?"program.complete-qualified":"program.complete-measured",input:positiveMeasuredTerm,out:positiveLocalTerm,
      requires:[is(slot(positiveMeasuredTerm,"qualified"),qualified),...(!qualified?[is(slot(positiveMeasuredTerm,"singularImmediate"),false)]:[]),is(slot(positiveMeasuredTerm,"plural"),false)],assign:{tail:literal(qualified?"qualified":"single")},selectedInputs:"left",realize:(_f,m)=>m.value})),
    deriveUnary({id:"program.complete-immediate",input:positiveMeasuredTerm,out:positiveLocalTerm,requires:[is(slot(positiveMeasuredTerm,"singularImmediate"),true),is(slot(positiveMeasuredTerm,"qualified"),false),is(slot(positiveMeasuredTerm,"plural"),false)],assign:{tail:literal("immediate")},selectedInputs:"left",realize:(_f,m)=>m.value}),
    deriveUnary({id:"program.complete-measured-group",input:positiveMeasuredTerm,out:positiveLocalTerm,requires:[is(slot(positiveMeasuredTerm,"plural"),true)],assign:{tail:literal("group")},selectedInputs:"left",realize:(_f,m)=>m.value}),
    ...[false,true].map(immediate=>deriveUnary({id:"program.noninitial-extent/"+(immediate?"order-point":"local"),input:positiveLocalTerm,out:noninitialPositive,
      requires:[immediate?is(slot(positiveLocalTerm,"tail"),"immediate"):isOneOf(slot(positiveLocalTerm,"tail"),"single","group","qualified")],
      assign:{tail:immediate?literal("single"):fromLeft("tail")},selectedInputs:"left",realize:(_f,p)=>p.value})),
    deriveUnary({id:"program.positive-local-completion",input:positiveLocalTerm,out:completeCourse,assign:{tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,p)=>p.value}),
    // The root spine begins at input start. Its local daughters are available
    // at every true position. A succeeding Then sees only whether the last complete term is a positive regimen.
    ...independentBlocks("program",completeCourse,courseBody,pendingProgramBoundary,completedUtterance,
      {tail:fromLeft("tail")},{},{tail:fromRight("tail")})
  ]
};
