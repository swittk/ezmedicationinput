import {qualifiedAction} from "../action/slot-projection";
import {standingTime} from "../temporal/intersection";
import {realizeOwnedTime} from "../temporal/owned-time";
import {occurrenceSource} from "../../domain";
import {actionSlots,copySelectedAddress,selectedAddressLayout,type SelectedAddress,negativeLicense,type NegativeLicense,lexicalMeasuredHead,measuredMemberPort} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {initialAction} from "../action/initial";
import {joinCare} from "./local-step-sequence";
import {boundedPort,deriveBinary,deriveUnary,literal,oneOf,slot,fromLeft,finiteMeet,fromRight} from "../../bounded";
import {agree,is,isOneOf,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import {clinicalSourceRegion} from "../program/source-region";
import {punctuationPort} from "../program/terminal";
import {connectivePort,postposedSequence} from "../program/markers";
import {completeCourse,positiveLocalTerm,selectedMember,type MemberRequirements} from "../program/completion";
import {AdviceRelation} from "../../../types";
import {keyParts,occurrenceRange} from "../../domain";
import {appendAtPhase} from "../program/sequence";

/** The two original completed daughters have different, explicit roles. A
 * bare verb may share an operator elsewhere; it is never a positive dose
 * witness here. A signed or guarded instruction remains its own member. */
type Eligibility="care"|"instruction"|"treatment"|"other";
const eligibility=oneOf("care","instruction","treatment","other");
const roles=oneOf("instruction","treatment");
type Role="instruction"|"treatment";type Evidence={eligibility:Eligibility;tail:"group"|"nonpositive"};
const shape={eligibility,tail:oneOf("group","nonpositive")};type Entry=Evidence&{role:Role;opposite:Role};
const operand=boundedPort<Entry,CompositionProgram>("procedure.selected-event",{role:roles,opposite:roles,...shape});
const first=boundedPort<Evidence&{opposite:Role},CompositionProgram>("procedure.original-local-step",{opposite:roles,...shape});
const marked=boundedPort<Evidence&{opposite:Role;separate:boolean},{l:CompositionProgram;op:ControlMarker;span:SelectedTokenSpan;careFirst:boolean}>("procedure.requires-event",{opposite:roles,separate:oneOf(false,true),...shape});
/** Only a family which has completed an original local instruction may
 * offer it. The word 'not' or absence of a dose are not capabilities. */
export function offerInstruction<I extends object>(p:Port<I,CompositionMember>,requires?:MemberRequirements<I>,careEligibility:boolean|ReturnType<typeof fromLeft>=false){return deriveUnary({
 id:"procedure.event/"+p.id,input:p,out:operand,requires,assign:{role:literal("instruction"),opposite:literal("treatment"),eligibility:typeof careEligibility==="boolean"?literal(careEligibility?"care":"instruction"):careEligibility,tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,m)=>selectedMember(m)});}
/** A positively authored medication lacking an Amount is a treatment, not
 * an executable prescription and not zero-unit care. */
export function offerUnmeasuredTreatment<I extends object>(p:Port<I,CompositionMember>){return deriveUnary({
 id:"procedure.event/"+p.id,input:p,out:operand,assign:{role:literal("treatment"),opposite:literal("instruction"),eligibility:literal("other"),tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,m)=>selectedMember(m)});}
function result(l:CompositionProgram,r:CompositionProgram,op:ControlMarker,span:SelectedTokenSpan,careFirst:boolean):CompositionProgram{
 const i=careFirst?l:r,m=careFirst?r:l;
 if(op.kind!=="then" || i.members.length!==1 || m.members.length!==1)return appendAtPhase(l,r,
   {kind:op.kind==="then"?"sequence":"coordination",sourceRange:op.sourceRange},op.key,false);
 const care=i.members[0],med=m.members[0],c=care.synsem,v=med.synsem.valence;
 const fs=c.valence.instructionActions,admin=med.administration;
 if(!fs?.length||!admin)return appendAtPhase(l,r,{kind:"sequence",sourceRange:op.sourceRange},op.key,false);
 const f=fs[careFirst?fs.length-1:0],ad={...(admin.owner?{action:admin.owner}:{nominal:admin.nominal}),administration:true as const,sourceRange:occurrenceRange(admin)},x={action:f,sourceRange:f.span};
 const edge={kind:AdviceRelation.Then,from:careFirst?x:ad,to:careFirst?ad:x,sourceRange:op.sourceRange};
 const left=l.members[0],right=r.members[0],lv=left.synsem.valence,rv=right.synsem.valence;
 const join=<T>(a:readonly T[]|undefined,b:readonly T[]|undefined)=>a||b?[...a??[],...b??[]]:undefined;
 const member={...med,key:[...keyParts(l.key),...keyParts(op.key),...keyParts(r.key)],sourceRange:{start:left.sourceRange.start,end:right.sourceRange.end},
  tokenSpans:[...left.tokenSpans??[],span,...right.tokenSpans??[]],
  temporalBoundary:{before:left.temporalBoundary?.before,after:right.temporalBoundary?.after},
  synsem:{...med.synsem,valence:{...v,instructionActions:join(lv.instructionActions,rv.instructionActions),instructionDirectives:join(lv.instructionDirectives,rv.instructionDirectives),
   instructions:join(lv.instructions,rv.instructions),instructionOnlyActions:join(lv.instructionOnlyActions,rv.instructionOnlyActions),
   instructionCoordinations:join(lv.instructionCoordinations,rv.instructionCoordinations),instructionWithholding:join(lv.instructionWithholding,rv.instructionWithholding),
   temporal:c.valence.temporal?{...v.temporal,constraints:[...lv.temporal?.constraints??[],...rv.temporal?.constraints??[]]}:v.temporal},
   cont:{...med.synsem.cont,scopedAdministrations:[...left.synsem.cont.scopedAdministrations??[],...right.synsem.cont.scopedAdministrations??[]],
    instructionRelations:[...left.synsem.cont.instructionRelations??[],edge,...right.synsem.cont.instructionRelations??[]]}}};
 return {key:member.key,members:[member],links:[]};
}
const antecedent=boundedPort<{}, {prior:CompositionProgram;span:SelectedTokenSpan}>("procedure.original-sequence-antecedent",{});
const subsequent=boundedPort<{}, {care:CompositionProgram;adverb:ControlMarker}>("procedure.subsequent-local-instruction",{});
const careGroup=boundedPort<{},CompositionProgram>("procedure.positive-care-sequence",{});
/** A comma can detach a completed, affirmatively finite care instruction;
 * a condition on that instruction does not change its valence. The left
 * operand may be a real treatment or a separately complete directive.
 * Neither a signed right operand nor an undosed treatment is a positive
 * care receipt. This never treats a bare comma as a sentence or as Then. */
const detached=boundedPort<{}, {p:CompositionProgram;op:ControlMarker;span:SelectedTokenSpan}>("procedure.detached-local-adjunct",{});
const parataxis=boundedPort<Evidence&{opposite:Role},CompositionProgram>("procedure.with-local-adjunct",{opposite:roles,...shape});
// A terminal disposition is an actual unqualified expulsion predicate and
// an authored sequencing edge, not an arbitrary later instruction. The
// completed rinse therefore exposes its one administration to exterior Time.
const finalDisposition=boundedPort<{}, {care:CompositionProgram;op:ControlMarker;span:SelectedTokenSpan}>("procedure.terminal-disposition",{});
const disposed=boundedPort<SelectedAddress&{qualified:boolean;negative:NegativeLicense},CompositionMember>("procedure.completed-contact-administration",{...selectedAddressLayout,qualified:oneOf(false,true),negative:negativeLicense});
export const finiteCareSequence:GrammarFamily={lexicalPorts:[],phraseRules:[
 deriveBinary({id:"procedure.mark-disposition",left:connectivePort,right:lexicalMeasuredHead,out:finalDisposition,
  leftRequires:[is(slot(connectivePort,"kind"),"then")],rightRequires:[is(slot(lexicalMeasuredHead,"expels"),true)],assign:{},selectedInputs:"both",
  realize:(_f,op,h)=>({care:selectedMember({start:h.start,end:h.end,value:publishActionMember(initialAction(h.value),"instruction-only")}),op:op.value,span:{start:op.start,end:op.end}})}),
 deriveBinary({id:"procedure.close-measured-disposition",left:actionSlots,right:finalDisposition,out:disposed,
  leftRequires:[is(slot(actionSlots,"durationValence"),"contact"),is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"basis"),"ordinary"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"selectedTime"),false),is(slot(actionSlots,"directiveMode"),"plain")],
  assign:{...copySelectedAddress(fromLeft),qualified:qualifiedAction,negative:fromLeft("negative")},
  selectedInputs:"both",realize:(_f,a,t)=>{const {care,op,span}=t.value;return result(selectedMember({start:a.start,end:a.end,value:publishActionMember(a.value)}),care,op,span,false).members[0];}}),

 // A bare time of day or local conditional can belong to Spit. Only an
 // actual recurrence here iterates the complete measured technique.
 deriveBinary({id:"procedure.repeat-completed-contact",left:disposed,right:standingTime,out:measuredMemberPort,weight:1,
  rightRequires:[is(slot(standingTime,"cadence"),true)],assign:{...copySelectedAddress(fromLeft),basis:literal("ordinary"),singularImmediate:literal(false),kind:literal("measured"),timeAuthority:literal("open-action"),before:literal(false),after:literal(false),qualified:fromLeft("qualified"),negative:fromLeft("negative")},
  selectedInputs:"both",realize:(_f,m,t)=>realizeOwnedTime(m.value,t.value,occurrenceSource(m.value.administration!),"administration")}),
 deriveBinary({id:"procedure.punctuated-local-care",left:punctuationPort,right:operand,out:detached,
  leftRequires:[is(slot(punctuationPort,"kind"),"comma")],rightRequires:[is(slot(operand,"eligibility"),"care")],assign:{},selectedInputs:"both",
  realize:(_f,p,m)=>({p:m.value,op:{kind:"boundary" as const,key:[p.value],sourceRange:{start:p.value.sourceStart,end:p.value.sourceEnd},listDelimiter:true as const},span:{start:p.start,end:p.end}})}),
 deriveBinary({id:"procedure.attach-local-adjunct",left:first,right:detached,out:parataxis,
  leftRequires:[isOneOf(slot(first,"eligibility"),"treatment","care","instruction")],assign:{opposite:fromLeft("opposite"),eligibility:fromLeft("eligibility"),tail:fromLeft("tail")},selectedInputs:"both",
  realize:(f,l,r)=>{const {p,op,span}=r.value;return f.eligibility!=="treatment"?joinCare(l.value,p,op,span):
   appendAtPhase(l.value,p,{kind:"independent",implicit:true,sourceRange:op.sourceRange},op.key,false);}}),
 deriveUnary({id:"procedure.continue-local-adjuncts",input:parataxis,out:first,fromRegion:clinicalSourceRegion.prefix,
  assign:{opposite:fromLeft("opposite"),eligibility:fromLeft("eligibility"),tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 ...[true,false].map(care=>deriveUnary({id:"procedure.complete-local-adjuncts/"+(care?"care":"treatment"),input:parataxis,out:completeCourse,
  requires:[care?isOneOf(slot(parataxis,"eligibility"),"care","instruction"):is(slot(parataxis,"eligibility"),"treatment")],assign:{tail:literal(care?"nonpositive":"group")},selectedInputs:"left",realize:(_f,m)=>m.value})),
 deriveUnary({id:"procedure.prescribed-term",input:positiveLocalTerm,out:operand,assign:{role:literal("treatment"),opposite:literal("instruction"),eligibility:literal("treatment"),tail:literal("group")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 // A complete positive event may itself cover punctuation: a referenced
 // prescription or a care step with a truly dotted Unit and its instrument.
 // Its genuine exterior start still licenses a local sister. The punctuation
 // remains available as a sentence separator in the independent reading.
 deriveUnary({id:"procedure.root-prescribed-exterior",input:operand,out:first,atStart:true,
  requires:[isOneOf(slot(operand,"eligibility"),"treatment","care")],
  assign:{opposite:fromLeft("opposite"),eligibility:fromLeft("eligibility"),tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveUnary({id:"procedure.start-selection",input:operand,out:first,fromRegion:clinicalSourceRegion.prefix,assign:{opposite:fromLeft("opposite"),eligibility:fromLeft("eligibility"),tail:fromLeft("tail")},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"procedure.explicit-mixed-link",left:first,right:connectivePort,out:marked,rightRequires:[isOneOf(slot(connectivePort,"kind"),"then","and")],
  assign:{opposite:fromLeft("opposite"),eligibility:fromLeft("eligibility"),tail:fromLeft("tail"),separate:fromRight("separate")},selectedInputs:"both",realize:(f,s,c)=>({l:s.value,op:c.value,span:{start:c.start,end:c.end},careFirst:f.opposite==="treatment"})}),
 // "Afterwards" refers to a genuine preceding event; it is neither an
 // order-relative point nor a local frequency. Keep the selected adverb and
 // the written coordinating link as separate physical source occurrences.
 deriveUnary({id:"procedure.linked-sequence-antecedent",input:marked,out:antecedent,requires:[is(slot(marked,"eligibility"),"treatment")],
  assign:{},selectedInputs:"left",realize:(_f,l)=>({prior:l.value.l,span:l.value.span})}),
 deriveBinary({id:"procedure.delimited-sequence-antecedent",left:first,right:punctuationPort,out:antecedent,leftRequires:[is(slot(first,"eligibility"),"treatment")],
  rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:{},selectedInputs:"both",realize:(_f,p,b)=>({prior:p.value,span:{start:b.start,end:b.end}})}),
 deriveBinary({id:"procedure.subsequent-care",left:operand,right:postposedSequence,out:subsequent,leftRequires:[is(slot(operand,"eligibility"),"care")],assign:{},selectedInputs:"both",
  realize:(_f,p,t)=>{const m=p.value.members[0],adverb=t.value;
   const member={...m,sourceRange:{start:m.sourceRange.start,end:adverb.sourceRange.end},tokenSpans:[...m.tokenSpans??[],{start:t.start,end:t.end}]};
   return {care:{key:p.value.key,members:[member],links:[]},adverb};}}),
 deriveBinary({id:"procedure.resolve-subsequent-care",left:antecedent,right:subsequent,out:completeCourse,assign:{tail:literal("group")},selectedInputs:"both",
  realize:(_f,l,r)=>result(l.value.prior,r.value.care,r.value.adverb,l.value.span,false)}),
 // Two completed nongiving instructions can have different signed or
 // conditional owners. Preserve each original member and scope instead of
 // fusing its facts or moving a guard onto its independent neighbor.
 deriveBinary({id:"procedure.independent-instructions",left:marked,right:operand,out:completeCourse,
  leftRequires:[is(slot(marked,"opposite"),"treatment"),is(slot(marked,"separate"),true)],rightRequires:[is(slot(operand,"role"),"instruction")],
  excludes:{left:{eligibility:"care"},right:{eligibility:"care"}},assign:{tail:literal("nonpositive")},selectedInputs:"both",
  realize:(_f,s,r)=>s.value.op.kind==="then"?joinCare(s.value.l,r.value,s.value.op,s.value.span):
    appendAtPhase(s.value.l,r.value,{kind:"coordination",sourceRange:s.value.op.sourceRange},s.value.op.key,false)}),
 deriveBinary({id:"procedure.local-instructions",left:marked,right:operand,out:careGroup,leftRequires:[is(slot(marked,"eligibility"),"care")],rightRequires:[is(slot(operand,"eligibility"),"care")],assign:{},selectedInputs:"both",
  realize:(_f,s,r)=>joinCare(s.value.l,r.value,s.value.op,s.value.span)}),
 deriveUnary({id:"procedure.continue-local-instructions",input:careGroup,out:first,fromRegion:clinicalSourceRegion.prefix,assign:{opposite:literal("treatment"),eligibility:literal("care"),tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"procedure.publish-local-instructions",input:careGroup,out:completeCourse,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"procedure.mixed-events",left:marked,right:operand,out:completeCourse,unify:[agree(slot(marked,"opposite"),slot(operand,"role"))],assign:{tail:finiteMeet("tail","tail","group","nonpositive")},
  selectedInputs:"both",realize:(_f,s,r)=>{const {l,op,span,careFirst}=s.value;return result(l,r.value,op,span,careFirst);}})
]};