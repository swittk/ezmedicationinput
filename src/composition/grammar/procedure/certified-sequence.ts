import {joinCare} from "./local-step-sequence";
import {boundedPort,deriveBinary,deriveUnary,literal,oneOf,slot,fromLeft} from "../../bounded";
import {agree,is,isOneOf,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionMember,CompositionProgram,ControlMarker,SelectedTokenSpan} from "../../domain";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {completeCourse,positiveLocalTerm,selectedMember,type MemberRequirements} from "../program/completion";
import {AdviceRelation} from "../../../types";
import {keyParts,occurrenceRange} from "../../domain";
import {appendAtPhase} from "../program/sequence";

/** The two original completed daughters have different, explicit roles. A
 * bare verb may share an operator elsewhere; it is never a positive dose
 * witness here. A signed or guarded instruction remains its own member. */
const bit=oneOf(false,true);
const roles=oneOf("instruction","treatment");
type Role="instruction"|"treatment";type Entry={role:Role;opposite:Role;positiveCare:boolean};
const operand=boundedPort<Entry,CompositionProgram>("procedure.selected-event",{role:roles,opposite:roles,positiveCare:bit});
const first=boundedPort<{opposite:Role;positiveCare:boolean},CompositionProgram>("procedure.original-local-step",{opposite:roles,positiveCare:bit});
const marked=boundedPort<{opposite:Role;positiveCare:boolean},{l:CompositionProgram;op:ControlMarker;span:SelectedTokenSpan;careFirst:boolean}>("procedure.requires-event",{opposite:roles,positiveCare:bit});
/** Only a family which has completed an original local instruction may
 * offer it. The word 'not' or absence of a dose are not capabilities. */
export function offerInstruction<I extends object>(p:Port<I,CompositionMember>,requires?:MemberRequirements<I>,positiveCare=false){return deriveUnary({
 id:"procedure.event/"+p.id,input:p,out:operand,requires,assign:{role:literal("instruction"),opposite:literal("treatment"),positiveCare:literal(positiveCare)},selectedInputs:"left",realize:(_f,m)=>selectedMember(m)});}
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
const careGroup=boundedPort<{},CompositionProgram>("procedure.positive-care-sequence",{});
export const finiteCareSequence:GrammarFamily={lexicalPorts:[],phraseRules:[
 deriveUnary({id:"procedure.prescribed-term",input:positiveLocalTerm,out:operand,assign:{role:literal("treatment"),opposite:literal("instruction"),positiveCare:literal(false)},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveUnary({id:"procedure.start-selection",input:operand,out:first,fromRegion:clinicalSourceRegion.prefix,assign:{opposite:fromLeft("opposite"),positiveCare:fromLeft("positiveCare")},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"procedure.explicit-mixed-link",left:first,right:connectivePort,out:marked,rightRequires:[isOneOf(slot(connectivePort,"kind"),"then","and")],
  assign:{opposite:fromLeft("opposite"),positiveCare:fromLeft("positiveCare")},selectedInputs:"both",realize:(f,s,c)=>({l:s.value,op:c.value,span:{start:c.start,end:c.end},careFirst:f.opposite==="treatment"})}),
 deriveBinary({id:"procedure.local-instructions",left:marked,right:operand,out:careGroup,leftRequires:[is(slot(marked,"positiveCare"),true)],rightRequires:[is(slot(operand,"positiveCare"),true)],assign:{},selectedInputs:"both",
  realize:(_f,s,r)=>joinCare(s.value.l,r.value,s.value.op,s.value.span)}),
 deriveUnary({id:"procedure.continue-local-instructions",input:careGroup,out:first,fromRegion:clinicalSourceRegion.prefix,assign:{opposite:literal("treatment"),positiveCare:literal(true)},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"procedure.publish-local-instructions",input:careGroup,out:completeCourse,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"procedure.mixed-events",left:marked,right:operand,out:completeCourse,unify:[agree(slot(marked,"opposite"),slot(operand,"role"))],assign:{tail:literal("group")},
  selectedInputs:"both",realize:(_f,s,r)=>{const {l,op,span,careFirst}=s.value;return result(l,r.value,op,span,careFirst);}})
]};