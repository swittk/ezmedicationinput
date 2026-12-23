import {boundedPort,deriveBinary,deriveUnary,literal,oneOf,slot,fromLeft} from "../../bounded";
import {is,agree,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {keyParts,type CompositionMember,type ControlMarker} from "../../domain";
import {positiveCareMember} from "../action/certified-care";
import {measuredMemberPort} from "../action/certified-ports";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {publishMember} from "../program/completion";
import {AdviceRelation} from "../../../types";

const roles=oneOf("instruction","administration");
type Role="instruction"|"administration";type Entry={role:Role;needs:Role};
const term=boundedPort<Entry,CompositionMember>("procedure.selected-event",{role:roles,needs:roles});
const first=boundedPort<{needs:Role},CompositionMember>("procedure.original-local-step",{needs:roles});
const linked=boundedPort<{needs:Role},{first:CompositionMember;edge:ControlMarker;careFirst:boolean}>("procedure.requires-event",{needs:roles});
const sequence=boundedPort<{},CompositionMember>("procedure.mixed-sequence",{});
function offer<T extends object>(p:Port<T,CompositionMember>,role:Role,needs:Role){return deriveUnary({id:"procedure.event/"+p.id,input:p,out:term,assign:{role:literal(role),needs:literal(needs)},selectedInputs:"left",realize:(_f,v)=>v.value});}
/** A care step is an authored instruction, not an independent dose stage.
 * The order of the actual head occurrences becomes one relation; dose,
 * clinical constraints and existing local timing retain their exact owner. */
function sequenceMember(first:CompositionMember,second:CompositionMember,link:ControlMarker,careFirst:boolean):CompositionMember{
 const medication=careFirst?second:first,care=careFirst?first:second;
 const m=medication.synsem,v=m.valence,c=care.synsem.valence;
 const a=care.selectedAction!.frame,b=medication.administration!.owner;
 const sourceCare={action:a,sourceRange:a.span},sourceMed={action:b,administration:true as const,sourceRange:b.span};
 const rel={kind:AdviceRelation.Then,from:careFirst?sourceCare:sourceMed,to:careFirst?sourceMed:sourceCare,sourceRange:link.sourceRange};
 const join=<T>(l:readonly T[]|undefined,r:readonly T[]|undefined)=>[...l??[],...r??[]];
 const lv=first.synsem.valence,rv=second.synsem.valence;
 return {...medication,key:[...keyParts(first.key),...keyParts(link.key),...keyParts(second.key)],sourceRange:{start:first.sourceRange.start,end:second.sourceRange.end},
   temporalBoundary:{before:first.temporalBoundary?.before,after:second.temporalBoundary?.after},
   synsem:{...m,valence:{...v,instructionActions:join(lv.instructionActions,rv.instructionActions),instructionDirectives:join(lv.instructionDirectives,rv.instructionDirectives),
    instructions:join(lv.instructions,rv.instructions),temporal:c.temporal?{
     ...v.temporal,constraints:join(first.synsem.valence.temporal?.constraints,second.synsem.valence.temporal?.constraints)}:v.temporal},
   cont:{...m.cont,instructionRelations:[...first.synsem.cont.instructionRelations??[],rel,...second.synsem.cont.instructionRelations??[]]}}};
}
export const finiteCareSequence:GrammarFamily={lexicalPorts:[],phraseRules:[
 offer(positiveCareMember,"instruction","administration"),offer(measuredMemberPort,"administration","instruction"),offer(timedMeasuredMemberPort,"administration","instruction"),
 deriveUnary({id:"procedure.start-selection",input:term,out:first,fromRegion:clinicalSourceRegion.prefix,assign:{needs:fromLeft("needs")},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"procedure.explicit-sequence",left:first,right:connectivePort,out:linked,rightRequires:[is(slot(connectivePort,"kind"),"then")],assign:{needs:fromLeft("needs")},selectedInputs:"both",realize:(f,s,c)=>({first:s.value,edge:c.value,careFirst:f.needs==="administration"})}),
 deriveBinary({id:"procedure.sequence-instruction-and-administration",left:linked,right:term,out:sequence,unify:[agree(slot(linked,"needs"),slot(term,"role"))],assign:{},selectedInputs:"both",realize:(_f,p,r)=>sequenceMember(p.value.first,r.value,p.value.edge,p.value.careFirst)}),
 publishMember(sequence)
]};
