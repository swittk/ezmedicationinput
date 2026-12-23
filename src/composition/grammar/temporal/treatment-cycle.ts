import {occurrenceSource} from "../../domain";
import {cycleDayRelations,type CourseQualification} from "./cycle-days";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {selectedAnchoredCycle} from "./anchored-cycle";
import {boundedPort,deriveUnary,deriveBinary,disjointUnion,fromLeft,fromRight,literal,oneOf,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {lexicalMeasuredHead} from "../action/certified-ports";
import type {LexicalHead,Source} from "../action/terms";
import {connectivePort} from "../program/markers";
import {punctuationPort} from "../program/terminal";
import {originalTimeWord} from "./word-ports";
import type {TimeValue} from "./values";
import {timeSlots} from "./values";
import type {TimingAtom} from "./intersection";
import {positiveLocalTerm,positiveMeasuredTerm,completedUtterance} from "../program/completion";
import {realizeOwnedTime} from "./owned-time";
import {getMedicationLexerLocalePack,type TreatmentCycleLexicon} from "../../../lexer/locale";
import {FhirPeriodUnit,AdviceArgumentRole} from "../../../types";
import type {Token} from "../../../parser-state";

export type UnitBasis="elapsed"|"fixed-civil"|"calendar";
export const unitBasis=oneOf("elapsed","fixed-civil","calendar");
export interface DurationFacet {precision:"point"|"range";basis:UnitBasis;integral:"yes"|"no"|"unproved"}
export const durationLayout={precision:oneOf("point","range"),basis:unitBasis,integral:oneOf("yes","no","unproved")};
export const courseSpan=boundedPort<DurationFacet,TimeValue>("course.governed-duration",durationLayout);
type Fixed={source:Source;value:number;unit:FhirPeriodUnit};
type CycleArguments={end:Source;period?:TimeValue;count?:number};
type Replay=CycleArguments&{head:Source};
const stated=oneOf(false,true),statedLayout={stated};
const args=boundedPort<{period:boolean;count:boolean},CycleArguments>("course.replay-arguments",{period:stated,count:stated});
const statedReplay=boundedPort<{},Replay>("course.interval-defined-replay",{}),closedWindow=boundedPort<{}, {on:Fixed;off?:Fixed;replay:Replay}>("course.original-windows",{});
const closedCycle=boundedPort<{},TimeValue>("course.closed-repeating-window",{}),qualification=boundedPort<{scope:"member"|"whole"},CourseQualification>("course.owner-qualified-time",{scope:oneOf("member","whole")}),scopedWindow=boundedPort<{scope:"member"|"whole"},CourseQualification>("course.scoped-window",{scope:oneOf("member","whole")}),cycleEnd=boundedPort<{},CourseQualification>("course.repeated-program-end",{});
const fixed=boundedPort<{},Fixed>("course.fixed-whole-civil-duration",{}),pause=boundedPort<{},LexicalHead>("course.pause-head",{}),
 replay=boundedPort<{},LexicalHead>("course.replay-head",{}),rest=boundedPort<{},Fixed>("course.rest-interval",{}),
 afterPause=boundedPort<{},Fixed>("course.local-rest",{}),invoke=boundedPort<{stated:boolean},Replay>("course.replay",statedLayout),afterSeparator=boundedPort<{stated:boolean},Replay>("course.local-replay",statedLayout),
 both=boundedPort<{}, {on:Fixed;off:Fixed}>("course.on-off",{}), countNominal=boundedPort<{}, {n:number;source:Source}>("course.repetitions",{}),
 countTerm=boundedPort<{}, {n:number;source:Source}>("course.qualified-repetitions",{}),
 countClosed=boundedPort<{}, {n:number;source:Source}>("course.full-count",{}),
 restLength=boundedPort<{},Fixed>("course.rest-length",{}),
 self=boundedPort<{},Source>("course.scheduled-replay",{});
const words=(id:string,entries:readonly (readonly string[])[]=[])=>originalTimeWord<{},Source,readonly string[]>(id,{},
 lexicalVocabulary(entries,r=>r,tokenText<Token>("lower")),{},(_r,s)=>s).port;
function through(a:Source,b:Source):Source{
 const input=a.input,range={start:a.range.start,end:b.range.end};return {input,range,first:a.first,last:b.last,provider:a.provider,get text(){return input.slice(range.start,range.end);}};
}
function localSeams<R>(src:Port<{},R>,out:Port<{},R>,id:string){
 return [
  deriveUnary({id:id+"/adjacent",input:src,out,assign:{},selectedInputs:"left",realize:(_f,d)=>d.value}),
  deriveBinary({id:id+"/successive",left:connectivePort,right:src,out,leftRequires:[isOneOf(slot(connectivePort,"kind"),"then","and")],
   assign:{},selectedInputs:"right",realize:(_f,_m,d)=>d.value}),
  deriveBinary({id:id+"/punctuated",left:punctuationPort,right:src,out,assign:{},selectedInputs:"right",realize:(_f,_m,d)=>d.value})
 ];
}
// All course-specific ports are source-local, non-recursive except the two
// disjoint (count / interval) replay slots. The root association is anchored
// at both ends: even competing regimen heads cannot contribute a Cartesian
// tape of owners. Amounts, counts, member history and real calendar values
// are materialized only for a selected proof.
const fixedRules=[
 deriveUnary({id:"course.exact-civil-span",input:courseSpan,out:fixed,requires:[is(slot(courseSpan,"precision"),"point"),is(slot(courseSpan,"basis"),"fixed-civil"),is(slot(courseSpan,"integral"),"yes")],
  assign:{},selectedInputs:"left",realize:(_f,c)=>({source:c.value.lexicalSource!,value:c.value.schedule.duration!,unit:c.value.schedule.durationUnit!})}),
 deriveUnary({id:"course.finite-pause-operator",input:lexicalMeasuredHead,out:pause,requires:[is(slot(lexicalMeasuredHead,"courseOperator"),"pause")],assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"course.original-replay-operator",input:lexicalMeasuredHead,out:replay,requires:[is(slot(lexicalMeasuredHead,"courseOperator"),"repeat")],assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"course.rest-with-duration",left:pause,right:restLength,out:rest,assign:{},selectedInputs:"both",realize:(_f,h,t)=>({...t.value,source:through(h.value.source,t.value.source)})}),
 ...localSeams(rest,afterPause,"course.rest-boundary"),
 deriveBinary({id:"course.active-rest-window",left:fixed,right:afterPause,out:both,assign:{},selectedInputs:"both",realize:(_f,a,r)=>({on:a.value,off:r.value})}),
 deriveUnary({id:"course.ordinary-replay-boundary",input:invoke,out:afterSeparator,assign:{stated:fromLeft("stated")},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveBinary({id:"course.marked-replay-boundary",left:connectivePort,right:invoke,out:afterSeparator,leftRequires:[isOneOf(slot(connectivePort,"kind"),"then","and")],
  assign:{stated:fromRight("stated")},selectedInputs:"right",realize:(_f,_m,r)=>r.value}),
 deriveBinary({id:"course.punctuated-replay-boundary",left:punctuationPort,right:invoke,out:afterSeparator,
  assign:{stated:fromRight("stated")},selectedInputs:"right",realize:(_f,_m,r)=>r.value}),
];
function qualify(p:import("../../kernel").Selected<import("../../domain").CompositionProgram>,c:import("../../kernel").Selected<CourseQualification>){
  const group=p.value,m=group.members[0],schedule=c.value.refine(m.synsem.head.schedule);
  const owned=realizeOwnedTime(m,c.value.time,occurrenceSource(m.administration!),"administration",schedule);
  return {key:[group,owned],members:[{...owned,tokenSpans:[{start:p.start,end:c.end}]}],links:[]};
}
export function ordinaryCourseSpan(out:Port<{readonly kind:TimingAtom},TimeValue>){return deriveUnary({id:"bound.asserted-duration",
 input:courseSpan,out,assign:{kind:literal("course")},selectedInputs:"left",realize:(_f,t)=>t.value});}
export function treatmentCycleFamily(
 number:Port<{readonly precision:"point"|"range";readonly integer:boolean},{readonly n:number;readonly high?:number;readonly source:Source}>,
 lead:Port<{readonly mode:"for"|"total"|"upper"},Source>,duration:Port<DurationFacet,TimeValue>,
 period:Port<{readonly kind:"period";readonly precision:"point"|"range"},TimeValue>,atomic:Port<{readonly kind:TimingAtom},TimeValue>):GrammarFamily{
 const configure=(lex:TreatmentCycleLexicon={},options?:import("../../../types").ParseOptions):GrammarFamily=>{
 const noun=words("course.cycle-classifier",lex.countNouns),reference=words("course.schedule-reference",lex.selfReference),
    program=words("course.self-referential-imperative",lex.programInstruction),intervalHead=words("course.interval-noun",lex.intervalHeads),
    total=words("course.total-introducer",lex.countIntroducers),inclusive=words("course.count-includes-first",lex.inclusiveCountTails);
 const ordinals=cycleDayRelations(lex,options,number,period,atomic,countClosed,lead,duration,qualification);
 return {lexicalPorts:[noun,reference,total,inclusive,program,intervalHead,...ordinals.lexicalPorts],phraseRules:[...fixedRules,...ordinals.phraseRules,
  // A whole-course recurrence is not a local timing modifier. Attach to the
  // actual selected measured regimen, not across an unrelated sibling or OR;
  // branch-local and conjunctively shared cycles need their own ownership proof.
  deriveUnary({id:"course.attached-window",input:qualification,out:scopedWindow,assign:{scope:fromLeft("scope")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"course.marked-qualification",left:punctuationPort,right:qualification,out:scopedWindow,leftRequires:[isOneOf(slot(punctuationPort,"kind"),"semicolon","comma")],
   assign:{scope:fromRight("scope")},selectedInputs:"right",realize:(_f,_p,c)=>c.value}),
  deriveUnary({id:"course.complete-window",input:scopedWindow,out:cycleEnd,requires:[is(slot(scopedWindow,"scope"),"whole")],assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"course.terminal-window",left:scopedWindow,right:punctuationPort,out:cycleEnd,leftRequires:[is(slot(scopedWindow,"scope"),"whole")],rightRequires:[is(slot(punctuationPort,"kind"),"sentence")],
   assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"course.repeat-positive-regimen",left:positiveMeasuredTerm,right:cycleEnd,out:completedUtterance,atStart:true,atEnd:true,
   leftRequires:[is(slot(positiveMeasuredTerm,"plural"),false)],assign:{},selectedInputs:"both",realize:(_f,p,c)=>qualify(p,c)}),
  // Local ordinal eligibility is attached to one originally measured member. It
  // neither repeats adjacent members nor licenses elision from unresolved scope.
  deriveBinary({id:"course.qualifies-local-member",left:positiveMeasuredTerm,right:scopedWindow,out:positiveLocalTerm,
   leftRequires:[is(slot(positiveMeasuredTerm,"plural"),false)],rightRequires:[is(slot(scopedWindow,"scope"),"member")],assign:{tail:literal("qualified")},
   selectedInputs:"both",realize:(_f,p,c)=>qualify(p,c)}),
  deriveUnary({id:"course.recurrent-window-ownership",input:closedCycle,out:qualification,assign:{scope:literal("whole")},selectedInputs:"left",
   realize:(_f,t)=>({time:t.value,refine:(old:HpsgScheduleFeature|undefined)=>{const cycle=t.value.schedule;
   const conflicted=old?.duration!==undefined&&(old.duration!==cycle.duration||old.durationUnit!==cycle.durationUnit||old.durationMax!==undefined);
   return conflicted?{...old,unresolvedCalendar:t.value.range}:old?.boundsStart&&cycle.repeatCycle?selectedAnchoredCycle(old,cycle,t.value.range,t.value.lexicalSource!.text):{...old,...cycle,
    sourceRanges:[...old?.sourceRanges??[],...cycle.sourceRanges??[t.value.range]]};
   }})}),
  deriveUnary({id:"course.governed-rest-length",input:fixed,out:restLength,assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"course.bare-rest-length",input:duration,out:restLength,requires:[is(slot(duration,"precision"),"point"),is(slot(duration,"integral"),"yes"),is(slot(duration,"basis"),"fixed-civil")],
   assign:{},selectedInputs:"left",realize:(_f,t)=>{const q=t.value.magnitude!;return {value:q.value,unit:q.unit,source:q.source};}}),
  deriveUnary({id:"course.implicit-program-reference",input:replay,out:self,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value.source}),
  deriveUnary({id:"course.deictic-program-instruction",input:program,out:self,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
  deriveBinary({id:"course.explicit-program-reference",left:replay,right:reference,out:self,assign:{},selectedInputs:"both",realize:(_f,h,p)=>through(h.value.source,p.value)}),
  deriveUnary({id:"course.unqualified-replay",input:self,out:invoke,assign:{stated:literal(false)},selectedInputs:"left",realize:(_f,h)=>({head:h.value,end:h.value})}),
  deriveUnary({id:"course.stated-interval",input:period,out:args,requires:[is(slot(period,"precision"),"point")],assign:{period:literal(true),count:literal(false)},selectedInputs:"left",
   realize:(_f,p)=>({period:p.value,end:p.value.lexicalSource??p.value.magnitude!.source})}),
  deriveBinary({id:"course.named-interval",left:intervalHead,right:duration,out:args,rightRequires:[is(slot(duration,"precision"),"point"),is(slot(duration,"basis"),"fixed-civil")],
   assign:{period:literal(true),count:literal(false)},selectedInputs:"right",realize:(_f,_h,t)=>({period:t.value,end:t.value.magnitude!.source})}),
  deriveUnary({id:"course.number-of-iterations",input:countClosed,out:args,assign:{period:literal(false),count:literal(true)},selectedInputs:"left",realize:(_f,n)=>({count:n.value.n,end:n.value.source})}),
  disjointUnion({id:"course.independent-replay-arguments",port:args,selectedInputs:"both",realize:(_f,a,b)=>({end:b.value.end,period:a.value.period??b.value.period,count:a.value.count??b.value.count})}),
  deriveBinary({id:"course.resolved-replay-arguments",left:self,right:args,out:invoke,assign:{stated:fromRight("period")},selectedInputs:"both",realize:(_f,h,q)=>({...q.value,head:h.value})}),
  deriveUnary({id:"course.bare-count",input:countTerm,out:countClosed,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"course.explicit-count-scope",left:countTerm,right:inclusive,out:countClosed,assign:{},selectedInputs:"both",realize:(_f,n,m)=>({...n.value,source:through(n.value.source,m.value)})}),
  deriveBinary({id:"course.total-iterations",left:total,right:countNominal,out:countTerm,assign:{},selectedInputs:"right",realize:(_f,_h,n)=>n.value}),
  deriveBinary({id:"course.number-of-cycles",left:number,right:noun,out:countNominal,leftRequires:[is(slot(number,"precision"),"point"),is(slot(number,"integer"),true)],
   assign:{},selectedInputs:"both",realize:(_f,n,u)=>({n:n.value.n,source:through(n.value.source,u.value)})}),
  deriveUnary({id:"course.bare-repetitions",input:countNominal,out:countTerm,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"course.stated-repetitions",left:lead,right:countNominal,out:countTerm,leftRequires:[isOneOf(slot(lead,"mode"),"for","total")],assign:{},selectedInputs:"right",realize:(_f,_m,n)=>n.value}),
  deriveBinary({id:"course.recur-after-stated-pause",left:both,right:afterSeparator,out:closedWindow,assign:{},selectedInputs:"both",realize:(_f,o,r)=>({...o.value,replay:r.value})}),
  deriveUnary({id:"course.requires-explicit-interval",input:afterSeparator,out:statedReplay,requires:[is(slot(afterSeparator,"stated"),true)],
   assign:{},selectedInputs:"left",realize:(_f,r)=>r.value}),
  deriveBinary({id:"course.recur-after-stated-interval",left:fixed,right:statedReplay,out:closedWindow,assign:{},selectedInputs:"both",realize:(_f,on,r)=>({on:on.value,replay:r.value})}),
  deriveUnary({id:"course.recur-active-window",input:closedWindow,out:closedCycle,assign:{},selectedInputs:"left",realize:(_f,source)=>{
    const {on,off,replay:r}=source.value,stated=r.period?.schedule;
    const length=(n:number|undefined,u:FhirPeriodUnit|undefined)=>n===undefined?undefined:u===FhirPeriodUnit.Week?n*7:u===FhirPeriodUnit.Day?n:undefined;
    const days=(q:Fixed)=>length(q.value,q.unit)!,explicit=length(stated?.period,stated?.periodUnit);
    const same=!off||on.unit===off.unit,unit=off?(same?on.unit:FhirPeriodUnit.Day):stated!.periodUnit!,
     value=off?(same?on.value+off.value:days(on)+days(off)):stated!.period!;
    const original=through(on.source,r.end),range=original.range;
    const mismatch=stated&&(explicit===undefined||stated.periodMax!==undefined||(off?explicit!==days(on)+days(off):explicit<days(on)));
    // Inconsistent authored totals remain visible as an unresolved cycle; never
    // execute the shorter period or ignore the expressly stated medication-free rest.
    const schedule=mismatch?{unresolvedCalendar:range,sourceRanges:[range]}:{duration:on.value,durationUnit:on.unit,repeatCycle:{value,unit,code:unit,system:"http://unitsofmeasure.org"},repeatCount:r.count,sourceRanges:[range]};
    return {lexicalSource:original,slots:timeSlots(schedule),schedule,range,origins:[on.source.first,...(off?[off.source.first]:[]),r.head.first,r.end.last],
     daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,span:range,text:original.text}}]};}})
 ]};};
 return {...configure(),configured:{byLocale:true,catalogKeys:["instructionConceptMap"],using:o=>configure(getMedicationLexerLocalePack(o.locale!)?.treatmentCycle,o)}};
}
