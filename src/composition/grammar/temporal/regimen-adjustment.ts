import {boundedPort,declaredLexical,deriveBinary,fromRight,fromLeft,lexicalVocabulary,lexRead,literal,oneOf,slot,tokenText} from "../../bounded";
import {is} from "../../kernel";
import type {Token} from "../../../parser-state";
import {PHASE_ADDITION_LEAD_SEQUENCES,PHASE_ADJUSTMENT_LEAD_SEQUENCES,SUPPLEMENTAL_DOSE_MODIFIERS} from "../../../hpsg/lexical-classes";
import lexicalClasses from "../../../hpsg/lexical-classes.json";
import {bareMeasure} from "../action/certified-ports";
import type {LocalNominal,Source} from "../action/terms";
import {courseBody} from "../program/completion";
import {appendAtPhase,lastProgramMember,refineTerminalMember} from "../program/sequence";
import {definitePositionReference,resolvePreviousPosition} from "./position-reference";
import {introducedPredecessor} from "./positive-phase";
import {postposedTime} from "./intersection";
import type {Transition} from "./phase-reference";
import {type TimeValue} from "./values";
import {realizeOwnedTime} from "./owned-time";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {type CompositionMember,type CompositionProgram} from "../../domain";

/** Add retains the previously selected regimen; a resultative change
 * replaces it. A resumption is not a transitive resultative. The old
 * multilingual spelling inventory supplies original heads and linkers;
 * constituent recognition never seeks an earlier/later Amount by text. */
type Tail="group"|"single";
interface Op {tail:Tail;source:Source}
interface MeasuredChange extends Op {quantity:LocalNominal; time?:TimeValue}
const endings=new Set(lexicalClasses.phaseTargetLinkers);
const rows:{parts:readonly string[];tail:Tail}[]=[];
for(const parts of PHASE_ADJUSTMENT_LEAD_SEQUENCES)if(parts.length>1&&endings.has(parts[parts.length-1]))
 rows.push({parts,tail:"single"});
for(const s of PHASE_ADDITION_LEAD_SEQUENCES){const parts=s.length>1&&SUPPLEMENTAL_DOSE_MODIFIERS.has(s[s.length-1])?s.slice(0,-1):s;
 rows.push({parts,tail:"group"});}
const inventory=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.parts,tokenText<Token>("canonical","lower"));
const layout={tail:oneOf("group","single")};
export const adjustmentHead=boundedPort<{tail:Tail},Op>("phase.original-measured-adjustment",layout,declaredLexical(inventory,
 {tail:lexRead("row","tail")},{realize:({match,source})=>({tail:match.row.tail,source:source as Source})},{source:"occurrence"}));
const measured=boundedPort<{tail:Tail},MeasuredChange>("phase.selected-change-quantity",layout);
type ChosenChange={previous:CompositionProgram;marker:Transition;change:MeasuredChange};
const localReplacement=boundedPort<{},ChosenChange>("phase.seeking-referenced-position",{});
const pending=boundedPort<{tail:Tail},ChosenChange>("phase.selected-change-recipient",layout);
function nextExtent(t:TimeValue):HpsgScheduleFeature{
 const s=t.schedule;return {duration:s.duration,durationMax:s.durationMax,durationUnit:s.durationUnit,
 durationMaxUnit:s.durationMaxUnit,durationComparator:s.durationComparator,boundsStart:s.boundsStart,boundsEnd:s.boundsEnd,phaseStartReference:s.phaseStartReference};
}
function nextParticipants(old:CompositionMember,r:MeasuredChange):CompositionProgram{
 const t=r.time!,a=r.quantity,prev=old.synsem;
 const m:CompositionMember={key:[r.source.first,a.argument],sourceRange:{start:r.source.range.start,end:t.range.end},
  administration:{nominal:a.argument,quantity:a.dose!},synsem:{head:{dose:a.dose,method:prev.head.method,route:prev.head.route},
  valence:{site:prev.valence.site},cont:{regimenAdjustment:r.tail==="group"?"add":"replace"}}};
 const changed=realizeOwnedTime(m,t,a.argument,"administration");
 if(r.tail==="single"){const replacement=resolvePreviousPosition(old,changed)??changed;return {key:replacement.key,members:[replacement],links:[]};}
 // An additive transition does not repeat the old *stage*. Carry only
 // the admitted drug and its own recurring visit into the NEW stage.
 // Its previously finite extent is replaced by the new stage's extent.
 const s=prev.head.schedule,temporal=prev.valence.temporal,extent=nextExtent(t);
 const held:CompositionMember={...old,key:[old,r.source.first],phase:undefined,synsem:{...prev,head:{...prev.head,schedule:{...s,...extent}},valence:{...prev.valence,
  temporal:temporal&&{...temporal,constraints:temporal.constraints?.filter(c=>c.value.duration===undefined&&c.value.boundsEnd===undefined&&c.value.boundsStart===undefined)}}}};
 return {key:[held,changed],members:[held,changed],links:[{kind:"coordination",from:0,to:1,sourceRange:r.source.range}]};
}
function closeChange({previous,marker,change}:ChosenChange,time:TimeValue){
 const next=nextParticipants(lastProgramMember(previous),{...change,time});
 return appendAtPhase(previous,next,{kind:"sequence",phaseBoundary:true,sourceRange:marker.sourceRange},marker.key,true);
}
export const adjustmentRules=[
 // An actually recognized resultative with no supplied target amount
 // cannot create a visit. Keep its original words unresolved and the
 // previously completed regimen, not a generic salvage of a safe prefix.
 deriveBinary({id:"phase.unfilled-resultative",left:introducedPredecessor,right:adjustmentHead,out:courseBody,atStart:true,
  assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,p,h)=>
   refineTerminalMember(p.value.previous,m=>({...m,residual:{range:h.value.source.range,tokens:{start:h.start,end:h.end}}}))}),
 deriveBinary({id:"phase.adjustment-amount",left:adjustmentHead,right:bareMeasure,out:measured,
  rightRequires:[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)],
  assign:{tail:fromLeft("tail")},selectedInputs:"both",realize:(_f,h,a)=>({...h.value,quantity:a.value})}),
 // A free-floating changed amount does not select a time. First discharge
 // the actual prior regimen and overt transition; this anchored constituent
 // has one physical left endpoint, and carries history only for realization.
 deriveBinary({id:"phase.change-selected-regimen",left:introducedPredecessor,right:measured,out:pending,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"overt"),is(slot(introducedPredecessor,"tail"),"single")],
  assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(_f,p,c)=>({...p.value,change:c.value})}),
 deriveBinary({id:"phase.adjustment-owned-time",left:pending,right:postposedTime,out:courseBody,atStart:true,
  assign:{tail:fromLeft("tail")},selectedInputs:"both",realize:(_f,p,t)=>closeChange(p.value,t.value)}),
 // A boundary alone is not Then. Only the actual original replacement and
 // its own definite reference, never an ordinary postposed Time, settle
 // this open local change. Add and an independent named drug cannot do so.
 deriveBinary({id:"phase.local-resultative-reference",left:introducedPredecessor,right:measured,out:localReplacement,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"dependent"),is(slot(introducedPredecessor,"tail"),"single")],
  rightRequires:[is(slot(measured,"tail"),"single")],assign:{},selectedInputs:"both",realize:(_f,p,c)=>({...p.value,change:c.value})}),
 deriveBinary({id:"phase.resolve-resultative-reference",left:localReplacement,right:definitePositionReference,out:courseBody,atStart:true,
  assign:{tail:literal("single")},selectedInputs:"both",realize:(_f,p,t)=>closeChange(p.value,t.value)})
];
