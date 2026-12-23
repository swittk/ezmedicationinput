import {namedCycleFeatures} from "./named-cycle";
import type {DurationFacet} from "./treatment-cycle";
import {boundedPort,deriveBinary,deriveUnary,disjointUnion,fromLeft,lexRead,literal,oneOf,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Source} from "../action/terms";
import type {TimeValue} from "./values";
import type {TimingAtom} from "./intersection";
import {timeSlots} from "./values";
import {originalTimeWord} from "./word-ports";
import {punctuationPort} from "../program/terminal";
import {magnitude,type NumberValue} from "../quantity/number-ports";
import type {TreatmentCycleLexicon} from "../../../lexer/locale";
import type {Token} from "../../../parser-state";
import {FhirPeriodUnit,AdviceArgumentRole,type CanonicalCycleDayConstraint,type FhirR6Coding,type ParseOptions} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {selectedCycleSource} from "../../../canonical/modifier-source";
import {selectedAnchoredCycle} from "./anchored-cycle";
import {shiftCalendarIsoDate} from "../../../hpsg/calendar-date-feature";

export interface CourseQualification {readonly time:TimeValue;readonly refine:(local:HpsgScheduleFeature|undefined)=>HpsgScheduleFeature}
interface NumberTerm {n:number;high?:number;source:Source}
interface Qualification {source:Source;period?:number;count?:number;anchor?:string;otherPeriod?:boolean;review?:boolean}
export interface Frame {source:Source;concept?:FhirR6Coding;period?:number}
export interface Ordinal {source:Source;low:number;high:number;onset:boolean}
export interface Selection {source:Source;ordinal?:Ordinal;frame?:Frame;maximum?:number;dayOne?:{source:Source;coding:FhirR6Coding}}
const flag=oneOf(false,true);
const named=boundedPort<{self:boolean;onset:boolean},Ordinal>("cycle.ordinal-with-head",{self:flag,onset:flag});
const selected=boundedPort<{},Selection>("cycle.free-or-governed-ordinal",{});
const framed=boundedPort<{},Frame>("cycle.original-frame",{});
const periodNominal=boundedPort<{},{n:number;source:Source}>("cycle.named-day-period",{});
const args=boundedPort<{anchor:boolean;count:boolean;period:boolean},Qualification>("cycle.period-count-anchor",{anchor:flag,count:flag,period:flag});
const countReview=boundedPort<{},NumberTerm>("cycle.reviewed-repetitions",{});
const argsEnd=boundedPort<{},Qualification>("cycle.qualified-arguments",{});
type Complete={selected:Selection;args?:Qualification};
const complete=boundedPort<{},Complete>("cycle.calendar-membership",{});
const words=(id:string,entries:readonly (readonly string[])[]=[])=>originalTimeWord<{},Source,readonly string[]>(id,{},
 lexicalVocabulary(entries,r=>r,tokenText<Token>("lower")),{},(_r,s)=>s).port;
const span=(a:Source,b:Source):Source=>{const range={start:a.range.start,end:b.range.end};return {input:a.input,range,first:a.first,last:b.last,provider:a.provider,get text(){return a.input.slice(range.start,range.end);}};};
function occurrence(o:Complete):CourseQualification{
 const selection=o.selected,d=selection.ordinal,a=o.args,where=a?span(selection.source,a.source):selection.source,range=where.range,period=a?.period??selection.frame?.period,cycles=a?.count;
 function restrict(local:HpsgScheduleFeature={}):HpsgScheduleFeature{
   const invalid=d&&(d.low<1||d.high<d.low||!Number.isSafeInteger(d.low)||!Number.isSafeInteger(d.high));
   const inconsistent=a?.otherPeriod||a?.period!==undefined&&selection.frame?.period!==undefined&&a.period!==selection.frame!.period;
   const reason=invalid?"invalid-cycle-day-range":inconsistent?"conflicting-cycle-length":period!==undefined&&(period<1||d!==undefined&&d.high>period)?"day-outside-cycle":
    cycles!==undefined&&cycles>1&&!period?"missing-cycle-length":d?.onset||!a?.anchor?"missing-or-unresolved-cycle-anchor":
    a?.review?"unresolved-cycle-eligibility":!period?"missing-cycle-length":cycles===undefined?"unbounded-cycle-count":"unsupported-anchored-cycle-window";
   // An actual independent review-count daughter supplies its own structured
   // number. The original domain wording does not also own that later clause.
   const constraint:CanonicalCycleDayConstraint={days:d&&!d.onset&&d.low===d.high?[d.low]:[],reason,
    sourceText:a?.review&&selection.frame?.concept?selection.source.text:where.text};
   if(d?.onset&&d.low===d.high)constraint.startDay=d.low;else if(d&&d.low!==d.high)constraint.dayRanges=[{low:d.low,high:d.high}];
   if(selection.frame?.concept)constraint.cycleConcept=selection.frame.concept;
   if(selection.maximum!==undefined)constraint.maxTreatmentDays=selection.maximum;
   if(selection.dayOne){constraint.dayOneEvent=selection.dayOne.coding;constraint.dayOneSourceText=selection.dayOne.source.text;}
   if(cycles!==undefined)constraint.cycles=cycles;
   if(period!==undefined)constraint.periodDays=period;
   if(a?.anchor)constraint.anchor=a.anchor;
   if(d&&selection.maximum===undefined&&!selection.dayOne&&!invalid&&!inconsistent&&!a?.review&&!d.onset&&d.low===d.high&&a?.anchor&&period&&d.high<=period&&cycles!==undefined&&
      !local.boundsStart&&!local.boundsEnd&&!local.cycleDayConstraint&&local.duration===undefined){
      const date=shiftCalendarIsoDate(a.anchor,d.low-1);
      if(date&&/^\d{4}-\d{2}-\d{2}$/u.test(date)){
       const reduced=selectedAnchoredCycle({...local,boundsStart:date},{duration:1,durationUnit:FhirPeriodUnit.Day,
        repeatCycle:{value:period,unit:"d",code:"d"},repeatCount:cycles},range,where.text);
       if(!reduced.cycleDayConstraint)return reduced;
      }
   }
   constraint.sourceBaseline=selectedCycleSource(constraint);
   return {...local,cycleDayConstraint:constraint,sourceRanges:[...local.sourceRanges??[],range]};
 }
 const facts=restrict(),time:TimeValue={lexicalSource:where,range,schedule:facts,slots:timeSlots(facts),origins:[where.first,where.last],
  daughters:[{sourceRange:range,value:facts,argument:{role:AdviceArgumentRole.Time,span:range,text:where.text}}]};
 return {time,refine:restrict};
}
/** Actual ordinal NP, optional named domain and three independent original
 * argument slots. Each closed range is stored as its endpoints. No rule
 * iterates over the represented treatment days or number of cycles. */
export function cycleDayRelations(lex:TreatmentCycleLexicon,options:ParseOptions|undefined,
 number:Port<{readonly precision:"point"|"range";readonly integer:boolean},NumberTerm>,
 period:Port<{readonly kind:"period";readonly precision:"point"|"range"},TimeValue>,
 atomic:Port<{readonly kind:TimingAtom},TimeValue>,iterations:Port<{},NumberTerm>,bound:Port<{mode:"for"|"total"|"upper"},Source>,duration:Port<DurationFacet,TimeValue>,out:Port<{scope:"member"|"whole"},CourseQualification>):GrammarFamily{
 const heads=(lex.dayHeads??[]).map(h=>({...h,onset:!!h.onset}));
 type Head=typeof heads[number];
 const head=originalTimeWord<{self:boolean;onset:boolean},{source:Source;onset:boolean},Head>("cycle.ordinal-governor",
  {self:flag,onset:flag},lexicalVocabulary(heads,r=>r.words,tokenText<Token>("lower")),{self:lexRead("row","self"),onset:lexRead("row","onset")},(h,source)=>({source,onset:h.onset})).port;
 const scopes=(lex.domainFrames??[]).filter(f=>!f.concept);
 const frame=originalTimeWord<{},Frame,typeof scopes[number]>("cycle.original-domain",{},lexicalVocabulary(scopes,r=>r.words,tokenText<Token>("lower")),{},(_s,source)=>({source})).port;
 const parts=namedCycleFeatures(lex,options,named,selected,bound,duration);
 const every=words("cycle.quantified-frame-governor",lex.quantifiedFrames),unit=words("cycle.original-interval-classifier",lex.intervalDayNouns),review=words("cycle.unresolved-qualifier",lex.reviewQualifiers);
 return {lexicalPorts:[head,frame,every,unit,review,...parts.lexicalPorts],phraseRules:[...parts.phraseRules,
  deriveBinary({id:"cycle.governed-day-ordinal",left:head,right:magnitude,out:named,rightRequires:[is(slot(magnitude,"integral"),"yes")],
   assign:{self:fromLeft("self"),onset:fromLeft("onset")},selectedInputs:"both",realize:(_f,h,n)=>{const q=n.value as NumberValue;return {source:span(h.value.source,q.source),onset:h.value.onset,low:q.value??q.range!.low,high:q.value??q.range!.high};}}),
  deriveUnary({id:"cycle.named-ordinal",input:named,out:selected,requires:[is(slot(named,"self"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>({source:n.value.source,ordinal:n.value})}),
  deriveUnary({id:"cycle.named-domain-frame",input:frame,out:framed,assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
  deriveBinary({id:"cycle.period-in-day-units",left:number,right:unit,out:periodNominal,leftRequires:[is(slot(number,"precision"),"point"),is(slot(number,"integer"),true)],
   assign:{},selectedInputs:"both",realize:(_f,n,u)=>({n:n.value.n,source:span(n.value.source,u.value)})}),
  deriveBinary({id:"cycle.measured-domain-frame",left:every,right:periodNominal,out:framed,assign:{},selectedInputs:"both",realize:(_f,h,p)=>({period:p.value.n,source:span(h.value,p.value.source)})}),
  deriveBinary({id:"cycle.ordinal-in-domain",left:named,right:framed,out:selected,assign:{},selectedInputs:"both",realize:(_f,n,f)=>({ordinal:n.value,frame:f.value,source:span(n.value.source,f.value.source)})}),
  deriveUnary({id:"cycle.civil-anchor",input:atomic,out:args,requires:[is(slot(atomic,"kind"),"date-start")],assign:{anchor:literal(true),count:literal(false),period:literal(false)},selectedInputs:"left",
   realize:(_f,t)=>({source:t.value.lexicalSource!,anchor:t.value.schedule.boundsStart})}),
  deriveUnary({id:"cycle.civil-period",input:period,out:args,requires:[is(slot(period,"precision"),"point")],assign:{anchor:literal(false),count:literal(false),period:literal(true)},selectedInputs:"left",
   realize:(_f,p)=>{const s=p.value.schedule;return {source:p.value.lexicalSource??p.value.magnitude!.source,otherPeriod:s.periodUnit!=="d"&&s.periodUnit!=="wk",period:s.periodUnit==="d"?s.period:s.periodUnit==="wk"?s.period!*7:undefined};}}),
  deriveUnary({id:"cycle.finite-iterations",input:iterations,out:args,assign:{anchor:literal(false),count:literal(true),period:literal(false)},selectedInputs:"left",realize:(_f,n)=>({count:n.value.n,source:n.value.source})}),
  deriveBinary({id:"cycle.reviewed-count",left:review,right:iterations,out:countReview,assign:{},selectedInputs:"both",
   realize:(_f,h,n)=>({...n.value,source:span(h.value,n.value.source)})}),
  deriveBinary({id:"cycle.marked-review",left:punctuationPort,right:countReview,out:args,leftRequires:[is(slot(punctuationPort,"kind"),"semicolon")],assign:{anchor:literal(false),count:literal(true),period:literal(false)},
   selectedInputs:"right",realize:(_f,_m,n)=>({count:n.value.n,review:true,source:n.value.source})}),
  disjointUnion({id:"cycle.independent-domain-arguments",port:args,selectedInputs:"both",
   realize:(_f,l,r)=>({source:span(l.value.source,r.value.source),anchor:l.value.anchor??r.value.anchor,period:l.value.period??r.value.period,count:l.value.count??r.value.count,otherPeriod:l.value.otherPeriod||r.value.otherPeriod,review:l.value.review||r.value.review})}),
  deriveUnary({id:"cycle.close-domain-arguments",input:args,out:argsEnd,assign:{},selectedInputs:"left",realize:(_f,r)=>r.value}),
  deriveUnary({id:"cycle.complete-selected-domain",input:selected,out:complete,assign:{},selectedInputs:"left",realize:(_f,d)=>({selected:d.value})}),
  deriveBinary({id:"cycle.attach-domain-arguments",left:selected,right:argsEnd,out:complete,assign:{},selectedInputs:"both",realize:(_f,d,a)=>({selected:d.value,args:a.value})}),
  deriveUnary({id:"cycle.qualifies-administered-regimen",input:complete,out,assign:{scope:literal("member")},selectedInputs:"left",realize:(_f,c)=>occurrence(c.value)})
 ]};
}
