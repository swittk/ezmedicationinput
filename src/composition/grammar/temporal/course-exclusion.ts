import {clinicalSourceRegion} from "../program/source-region";
import {civilDayEdge} from "./civil-day-origin";
import {boundedPort,deriveUnary,deriveBinary,slot,literal} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {keyParts,type CompositionProgram,type CompositionMember} from "../../domain";
import {nonadministeringTerm} from "../directive-scope/nonadministering";
import {positiveMeasuredTerm,completedUtterance} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {nounTarget} from "../directive-scope/dose-reference";
import {negativeNominalLead} from "../directive-scope/substance-ellipsis";
import {medicationNominal} from "../action/nominal-theme";
import {instructionMember} from "../directive-scope/publication";
import type {SignedAction} from "../directive-scope/signed-result";
import type {Source,LocalNominal} from "../action/terms";
import {selectDoseFreeWindow,singleProhibition,remainingInterval,sourceSignedWindow} from "./dose-free-window";
import {registerIntrinsicActionDirective} from "../../../hpsg/action-binding";
import {getMedicationInstructionAction,medicationInstructionActionCoding,medicationInstructionActionCodings} from "../../../instruction-action-terminology";
import {getRegisteredSigLocalizations} from "../../../localization-registry";
import {AdviceForce,EventTiming,FhirPeriodUnit,type AdviceFrame} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import type {IndexedWindow} from "./treatment-position";
import {timeSlots,TimeSlot} from "./values";
export const wholeDoseProhibition=boundedPort<{},SignedAction>("course.whole-dose-prohibition",{});
type Exclusion={window:IndexedWindow;action:SignedAction};
const excluded=boundedPort<{},Exclusion>("course.original-dose-free-window",{});
const closed=boundedPort<{},Exclusion>("course.punctuated-dose-free-window",{});
const pending=boundedPort<{},CompositionProgram>("course.awaiting-local-eligibility",{});
function noDose(op:Source,n:LocalNominal):SignedAction{
 const d=getMedicationInstructionAction("withhold-administration")!,span={start:op.range.start,end:n.source.range.end};
 const frame:AdviceFrame={predicate:{lemma:d.code,semanticClass:d.semanticClass,display:d.display,i18n:d.i18n,codings:medicationInstructionActionCodings(d)},
  coding:medicationInstructionActionCoding(d),force:AdviceForce.Warning,args:[],span,sourceText:op.input.slice(span.start,span.end),origin:"grammar"};
 return {frame,directive:registerIntrinsicActionDirective(frame,{head:op.range,explicit:true}),input:op.input,...span,operator:op,target:{frame,targetComplete:true,targetSource:[n.source.range],target:{sourceActionRanges:[frame.span]}}};
}
function select(a:SignedAction,w:IndexedWindow):Exclusion{
 const i18n:Record<string,string>={};for(const l of getRegisteredSigLocalizations())if(l.course?.onTreatmentDays)i18n[l.locale]=l.course.onTreatmentDays(w.start+1,w.end);
 return {window:w,action:selectDoseFreeWindow(a,w.source.input,w.source.range,i18n,"treatment-day-window")};
}
const unsupported=TimeSlot.Count|TimeSlot.Reference|TimeSlot.Cycle|TimeSlot.Window|TimeSlot.OccurrenceLimit|TimeSlot.DoseLimit;
function dayQty(q:{value?:number;code?:string;unit?:string;comparator?:string}|undefined){if(!q||q.comparator||q.value===undefined||!Number.isSafeInteger(q.value))return;const u=q.code??q.unit;return u==="d"?q.value:u==="wk"?q.value*7:undefined;}
function restrict(p:CompositionProgram,e:Exclusion):CompositionProgram{
 const m=p.members[0],v=m.synsem.valence,base=m.synsem.head.schedule??{},prior=m.synsem.cont.clinicalAdjunct,w=e.window,a=e.action,range=a.frame.span;
 const first=base.treatmentStartOffsetDays??0,explicit=prior?.courseEnd,stated=explicit?.anchor==="treatment-day-start"&&!explicit.displacementRange?dayQty(explicit.displacement):undefined;
 const duration=dayQty({value:base.duration,unit:base.durationUnit,comparator:base.durationComparator});
 const stop=duration===undefined?undefined:first+duration;
 // An exact Now belongs to its original day. A hold must never move that
 // once-only event to the end of the medication-free interval.
 const onceNow=base.when?.length===1&&base.when[0]===EventTiming.Immediate;
 const end=stated===undefined?(stop??(onceNow?first+1:undefined)):
  Math.min(stated,stop??(onceNow?first+1:Infinity));
 const cut=remainingInterval(first,end??Infinity,w.start,w.end,(x,y)=>x-y),overlaps=cut!=="unchanged";
 const cyclic=base.period===1&&base.periodUnit===FhirPeriodUnit.Day||!!base.timeOfDay?.length||!!base.when?.length&&!onceNow;
 // An absolute date, an elapsed multi-day rhythm or a finite count cannot
 // be re-anchored. Preserve its original positive and inhibitor together
 // without publishing unconditional visits.
 const comparable=(!base.phaseStartReference||base.phaseStartReference==="treatment-day-start")&&(!explicit||stated!==undefined)&&
  (!prior?.courseStart||prior.courseStart.anchor==="treatment-day-start")&&!(timeSlots(base)&unsupported)&&!base.boundsStart&&!base.boundsEnd&&
  base.frequencyMax===undefined&&base.periodMax===undefined&&!base.unresolvedCalendar&&!base.unresolvedClock&&!base.unresolvedPhaseStart&&
  !base.relativeAdministrationInterval&&base.administrationOffsetMinutes===undefined&&!base.weekdayOrdinal&&!base.calendarEvents?.length;
 const safe=comparable&&cyclic&&!onceNow&&
  (!base.period||base.period===1&&base.periodUnit===FhirPeriodUnit.Day)&&base.durationMax===undefined&&(base.duration===undefined||duration!==undefined);
 let lo=first,hi=end,ok=comparable&&(!overlaps||safe);
 if(overlaps&&safe){
  if(cut==="startAfter")lo=w.end;
  else if(cut==="endBefore")hi=w.start;
  else ok=false;
 }
 if(hi!==undefined&&hi<=lo)ok=false;
 const changed=overlaps&&ok;
 const syn=m.synsem,sch:HpsgScheduleFeature=changed?{...base,treatmentStartOffsetDays:lo,phaseStartReference:"treatment-day-start",
  ...(duration!==undefined&&hi!==undefined?{duration:hi-lo,durationUnit:FhirPeriodUnit.Day}:{})}:base;
 const bound=changed&&hi!==undefined?{courseEnd:{anchor:"treatment-day-start" as const,displacement:{value:hi,code:"d" as const,unit:"d"}}}:{};
 const warning=instructionMember([a],range,[a.frame]),wv=warning.synsem.valence;
 const rangeOrd={start:Math.min(range.start,m.sourceRange.start),end:Math.max(range.end,m.sourceRange.end)};
 const next:CompositionMember={...m,key:[...keyParts(m.key),a.frame],sourceRange:rangeOrd,synsem:{...syn,head:{...syn.head,schedule:sch},
  cont:{...syn.cont,clinicalAdjunct:{...prior,...bound,localRanges:[...prior?.localRanges??[],range],evidence:[...prior?.evidence??[],{kind:"calendar-exclusion",rule:"course.signed-treatment-window",ranges:[range]}]}},
  valence:{...v,...(!ok?{unresolvedAdministrationScope:"adjacent" as const}:{}),instructionActions:[...v.instructionActions??[],a.frame],instructionOnlyActions:[...v.instructionOnlyActions??[],a.frame],
   instructionWithholding:[...v.instructionWithholding??[],...wv.instructionWithholding??[]],instructionDirectives:[...v.instructionDirectives??[],...wv.instructionDirectives!],instructions:[...v.instructions??[],...wv.instructions!]}}};
 return {key:next.key,members:[next],links:[]};
}
export function heldCourseWindowRules<V>(window:Port<{},V>,v:(p:V)=>IndexedWindow){return [
 deriveBinary({id:"course.prohibitive-dose-noun",left:negativeNominalLead,right:medicationNominal,out:wholeDoseProhibition,rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],assign:{},selectedInputs:"both",realize:(_f,n,d)=>noDose(n.value,d.value)}),
 deriveUnary({id:"course.prohibitive-dose-reference",input:nounTarget,out:wholeDoseProhibition,requires:[is(slot(nounTarget,"complete"),true),is(slot(nounTarget,"wholeDose"),true)],assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
 // An explicitly addressed dose-free interval is more informative than a
 // negative generic Give with a local date, disconnected from the regimen.
 deriveBinary({id:"course.signed-treatment-window",weight:1,left:wholeDoseProhibition,right:window,out:excluded,assign:{},selectedInputs:"both",realize:(_f,h,t)=>select(h.value,v(t.value))}),
 // A source-complete prohibition is the same course operand after an
 // indexed section as after a named anchor. Keep its own civil-day origin.
 deriveUnary({id:"course.original-indexed-exclusion",input:excluded,out:sourceSignedWindow,fromRegion:clinicalSourceRegion.through,assign:{},selectedInputs:"left",realize:(_f,e)=>{
  const {action,window:w}=e.value;return {action,w:{start:{source:w.source,boundary:civilDayEdge(w.start)},end:{source:w.source,boundary:civilDayEdge(w.end)}}};
 } }),
 deriveBinary({id:"course.close-signed-window",left:excluded,right:punctuationPort,out:closed,rightRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon","comma")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"course.unassigned-dose-free-window",input:excluded,out:nonadministeringTerm,assign:{hasReference:literal(true)},selectedInputs:"left",realize:(_f,e)=>singleProhibition(e.value.action)}),
 // An isolated final comma can still close the original authored fragment;
 // an embedded punctuation mark must retain its own grammatical edge.
 deriveUnary({id:"course.standalone-signed-period/"+closed.id,input:closed,out:completedUtterance,atStart:true,atEnd:true,assign:{},selectedInputs:"left",realize:(_f,e)=>singleProhibition(e.value.action)}),
 deriveBinary({id:"course.local-eligibility-boundary",left:positiveMeasuredTerm,right:punctuationPort,out:pending,leftRequires:[is(slot(positiveMeasuredTerm,"qualified"),false),is(slot(positiveMeasuredTerm,"plural"),false)],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
 deriveBinary({id:"course.postposed-free-period",left:pending,right:excluded,out:positiveMeasuredTerm,assign:{qualified:literal(true),plural:literal(false),singularImmediate:literal(false)},selectedInputs:"both",realize:(_f,m,e)=>restrict(m.value,e.value)}),
 deriveBinary({id:"course.preposed-free-period",left:closed,right:positiveMeasuredTerm,out:positiveMeasuredTerm,rightRequires:[is(slot(positiveMeasuredTerm,"qualified"),false),is(slot(positiveMeasuredTerm,"plural"),false)],assign:{qualified:literal(true),plural:literal(false),singularImmediate:literal(false)},selectedInputs:"both",realize:(_f,e,m)=>restrict(m.value,e.value)})
];}
