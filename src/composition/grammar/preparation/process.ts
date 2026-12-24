import {withProcedureArguments} from "../procedure/local-time";
import {TimeSlot,selectedLocalTimeArgument,timeSlots,type TimeValue} from "../temporal/values";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,literal,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {AdviceArgumentRole,AdviceRelation,type TextRange} from "../../../types";
import {type ControlMarker} from "../../domain";
import type {ClinicalAction} from "../action/terms";
import {actionSlots,flag} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {connectivePort} from "../program/markers";
import {punctuationPort} from "../program/terminal";
import {clinicalSourceRegion} from "../program/source-region";
export interface Step { action:ClinicalAction; link?:ControlMarker; gap?:TextRange; previous?:Step }
export interface Processed {action:ClinicalAction;step?:Step;portionCadence?:TimeValue}
/** Original governed companions refine a prepared material. Only an unmeasured
 * affirmative material-changing action may carry the same portion forward;
 * a second amount, patient, object, negator or alternative is not this step. */
export function processSteps(product:Port<{committedDestination:boolean;ocularPermit:boolean},Processed>){
 const step=boundedPort<{},ClinicalAction>("product.unmeasured-manipulation",{}),edge=boundedPort<{},Step>("product.marked-manipulation",{});
 const local=boundedPort<{ocularPermit:boolean},Processed>("product.locally-scoped-portion",{ocularPermit:flag});
 return [
  deriveUnary({id:"product.local-material-for-transformation",input:product,out:local,requires:[is(slot(product,"committedDestination"),false)],fromRegion:clinicalSourceRegion.prefix,assign:{ocularPermit:fromLeft("ocularPermit")},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveUnary({id:"product.material-transformation",input:actionSlots,out:step,requires:[is(slot(actionSlots,"productSlot"),"transform"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false),is(slot(actionSlots,"selectedSite"),false),is(slot(actionSlots,"material"),"accompaniment"),is(slot(actionSlots,"medicationTheme"),"empty")],assign:{},selectedInputs:"left",realize:(_f,s)=>s.value}),
  deriveUnary({id:"product.immediate-manipulation",input:step,out:edge,assign:{},selectedInputs:"left",realize:(_f,s)=>({action:s.value})}),
  deriveBinary({id:"product.linked-manipulation",left:connectivePort,right:step,out:edge,leftRequires:[isOneOf(slot(connectivePort,"kind"),"and","then")],assign:{},selectedInputs:"both",realize:(_f,l,s)=>({link:l.value,action:s.value})}),
  deriveBinary({id:"product.punctuated-manipulation",left:punctuationPort,right:step,out:edge,leftRequires:[isOneOf(slot(punctuationPort,"kind"),"comma","semicolon")],assign:{},selectedInputs:"both",realize:(_f,l,s)=>({action:s.value,gap:{start:l.value.sourceStart,end:l.value.sourceEnd}})}),
  deriveBinary({id:"product.modify-prepared-material",left:local,right:edge,out:product,assign:{committedDestination:literal(false),ocularPermit:fromLeft("ocularPermit")},selectedInputs:"both",realize:(_f,p,s)=>({...p.value,step:{...s.value,previous:p.value.step}})})
 ];
}
/** A preparation's selected Time remains an argument of that very action,
 * not an administration. In particular a timed vehicle or preparation must
 * not replace the independent consumer's explicit dose or cadence. */
export function localPreparation(a:ClinicalAction):Processed{
 const t=a.standingTime;if(!t)return {action:a};
 const range={start:Math.min(a.frame.span.start,t.range.start),end:Math.max(a.frame.span.end,t.range.end)};
 let covered=0;for(const d of t.daughters??[])covered|=timeSlots(d.value);
 const args=covered===t.slots&&t.daughters?.length&&!t.calendarRestriction?t.daughters.map(selectedLocalTimeArgument):
  [{role:AdviceArgumentRole.Time,text:a.head!.source.input.slice(t.range.start,t.range.end),span:t.range,authoredPhrase:true as const}];
 // Repetition of the actual prepared portion can describe the linked use of
 // that entire portion. A preparation clock, threshold, duration or maximum
 // is local; none gives a patient a new occurrence.
 return {action:{...withProcedureArguments(a,args,range,t.schedule),standingTime:undefined},
  portionCadence:t.slots===TimeSlot.Cadence&&!t.calendarRestriction?t:undefined};
}
export function processGraph(owner:ClinicalAction,step?:Step,receiving?:Pick<Step,"action"|"link"|"gap">){
 const rest:Pick<Step,"action"|"link"|"gap">[]=[];for(let s=step;s;s=s.previous)rest.push(s);rest.reverse();if(receiving)rest.push(receiving);
 const acts=[owner],coord=[],relations=[];let previous=owner;
 for(const s of rest){const l=s.link,a=s.action;
  if(l?.kind==="and")coord.push({left:previous.frame,right:a.frame,coordination:"conjunction" as const,sourceRange:l.sourceRange});
  if(!l || l.kind==="then")relations.push({kind:AdviceRelation.Then,from:{action:previous.frame,sourceRange:previous.frame.span},to:{action:a.frame,sourceRange:a.frame.span},...(!l?{implicit:true as const}:{}),sourceRange:l?.sourceRange??s.gap??{start:previous.frame.span.end,end:a.frame.span.start}});
  acts.push(a);previous=a;
 }
 return {frames:acts.map(x=>x.frame),directives:acts.map(x=>x.directive),coord:coord.length?coord:undefined,relations:relations.length?relations:undefined};
}
export function preparationInstructions(p:Processed){
 const m=publishActionMember(p.action,"instruction-only");if(!p.step)return m;
 const {frames,directives,coord,relations}=processGraph(p.action,p.step);
 return {...m,key:[p.action,p.step],sourceRange:{start:m.sourceRange.start,end:p.step.action.frame.span.end},synsem:{...m.synsem,valence:{...m.synsem.valence,instructionActions:frames,instructionOnlyActions:frames,instructionDirectives:directives,instructionCoordinations:coord},cont:{...m.synsem.cont,instructionRelations:relations}}};
}
