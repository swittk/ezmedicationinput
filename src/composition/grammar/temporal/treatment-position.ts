import {civilDayStart,civilDayEdge} from "./civil-day-origin";
/** A treatment position addresses an indexed civil day or week of the original
 * order, not an elapsed interval, dated appointment, or additional dose. */
import {boundedPort,deriveBinary,deriveUnary,fromRight,fromLeft,oneOf,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {Source} from "../action/terms";
import {number as originalNumber} from "../quantity/number-ports";
import {courseStartGovernor,onward,onwardHeading} from "./phase-reference";
import type {UnitBasis} from "./period-port";
import type {TimingAtom} from "./intersection";
import {standingTime,roleEquations} from "./intersection";
import {sectionDomain,nextHeading} from "./section-domain";
import {TimeSlot,type TimeValue} from "./values";
import {AdviceArgumentRole,FhirPeriodUnit} from "../../../types";
import {treatmentPeriodLabels} from "../../../locale-realization";
import {heldCourseWindowRules} from "./course-exclusion";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

type Precision={precision:"point"|"range"};
const precision={precision:oneOf("point","range")};
type Index={n:number;high?:number;source:Source};
type Unit={unit:FhirPeriodUnit;source:Source};
type CivilUnit=Port<{original:true;basis:UnitBasis},Unit>;
const opened=boundedPort<{},TimeValue>("course.original-indexed-onset",{});
const civil=boundedPort<{},Unit>("course.civil-index-unit",{});
const post=boundedPort<Precision,Index>("course.postposed-index",precision);
export const authenticOrdinal=boundedPort<{},Index>("course.authentic-ordinal",{});
const namedPeriod=boundedPort<Precision,Index&Unit>("course.indexed-period",precision);
const through=(a:Source,b:Source):Source=>({...a,last:b.last,range:{start:a.range.start,end:b.range.end},text:a.input.slice(a.range.start,b.range.end)});
function join(d:Unit,n:Index,postposed:boolean){return {unit:d.unit,n:n.n,high:n.high,source:postposed?through(d.source,n.source):through(n.source,d.source)};}
function position(source:Source,p:Unit&Index,closed:boolean):TimeValue{
 const range=source.range,days=p.unit===FhirPeriodUnit.Week?7:1,offset=(p.n-1)*days;
 const end=(p.high??p.n)*days;
 const schedule=civilDayStart(offset,range);
 return {slots:TimeSlot.Start|(closed?TimeSlot.End:0),range,schedule,lexicalSource:source,origins:[source.first,p.source.first,p.source.last],
  ...(closed?{calendarRestriction:{courseEnd:civilDayEdge(end),localRanges:[range],evidence:[{rule:"course.closed-indexed-period",kind:"course-boundary" as const,ranges:[range]}]}}:{}),
  daughters:[{sourceRange:range,value:schedule,argument:{role:AdviceArgumentRole.Time,authoredPhrase:true,text:source.text,span:range,...(!closed?{normalized:"treatment-period-start/"+p.unit,i18n:treatmentPeriodLabels("treatment-period-start/"+p.unit,p.n)}:{})}}]};
}
// A governed indexed period is a civil domain. Its sign is supplied by the
// selecting occurrence, not by the period itself.
export interface IndexedWindow {readonly start:number;readonly end:number;readonly source:Source}
const governed=boundedPort<{},Index&Unit>("course.governed-civil-domain",{});
const asWindow=(p:Index&Unit):IndexedWindow=>{const scale=p.unit===FhirPeriodUnit.Week?7:1;return {start:(p.n-1)*scale,end:(p.high??p.n)*scale,source:p.source};};
export function treatmentPositionRules(out:Port<{readonly kind:TimingAtom},TimeValue>,unit:CivilUnit,ordinalMarker:Port<{},Source>,article:Port<{},Source>,positionGovernor:Port<{readonly kind:TimingAtom},Source>,indexHeadingDelimiter:Port<{},Source>){
 return [
  deriveUnary({id:"course.indexable-civil-unit",input:unit,out:civil,requires:[is(slot(unit,"basis"),"fixed-civil")],assign:{},selectedInputs:"left",realize:(_f,u)=>u.value}),
  deriveUnary({id:"course.numeric-postindex",input:originalNumber,out:post,requires:[is(slot(originalNumber,"positive"),true),is(slot(originalNumber,"integral"),"yes")],assign:{precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,n)=>({n:n.value.value??n.value.range!.low,high:n.value.range?.high,source:n.value.source})}),
  deriveUnary({id:"course.ordinal-postindex",input:authenticOrdinal,out:post,assign:{precision:literal("point")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"course.civil-marked-index",left:unit,right:ordinalMarker,out:civil,leftRequires:[is(slot(unit,"basis"),"fixed-civil")],assign:{},selectedInputs:"both",realize:(_f,u,m)=>({...u.value,source:through(u.value.source,m.value)})}),
  deriveBinary({id:"course.index-after",left:civil,right:post,out:namedPeriod,assign:{precision:fromRight("precision")},selectedInputs:"both",realize:(_f,d,n)=>join(d.value,n.value,true)}),
  deriveBinary({id:"course.index-before",left:authenticOrdinal,right:civil,out:namedPeriod,assign:{precision:literal("point")},selectedInputs:"both",realize:(_f,n,d)=>join(d.value,n.value,false)}),
  deriveBinary({id:"course.determined-index",left:article,right:namedPeriod,out:determined,assign:{precision:fromRight("precision")},selectedInputs:"both",realize:(_f,a,p)=>({...p.value,source:through(a.value,p.value.source)})}),
  deriveBinary({id:"course.governed-indexed-period",left:positionGovernor,right:namedPeriod,out:governed,assign:{},selectedInputs:"both",realize:(_f,p,n)=>({...n.value,source:through(p.value,n.value.source)})}),
  deriveUnary({id:"course.positive-civil-domain",input:governed,out:standingTime,assign:roleEquations(k=>literal(k==="start"||k==="end")),selectedInputs:"left",realize:(_f,n)=>position(n.value.source,n.value,true)}),
  ...heldCourseWindowRules(governed,asWindow),nextHeading(namedPeriod),
  ...[indexHeadingDelimiter,onwardHeading].map(marker=>deriveBinary({id:marker===onwardHeading?"course.open-indexed-heading":"course.closed-indexed-period",left:namedPeriod,right:marker,out:sectionDomain,
    leftRequires:marker===onwardHeading?[is(slot(namedPeriod,"precision"),"point")]:[],assign:{},selectedInputs:"both",realize:(_f,n,m)=>{
    const source=through(n.value.source,m.value),w=asWindow(n.value);
    return {source,start:{source,boundary:civilDayEdge(w.start)},...(marker===indexHeadingDelimiter?{end:{source,boundary:civilDayEdge(w.end)}}:{})};
  }})),
  ...[namedPeriod,determined].map(p=>deriveBinary({id:"course.start-at-index/"+p.id,left:courseStartGovernor,right:p,out:opened,rightRequires:[is(slot(p,"precision"),"point")],assign:{},selectedInputs:"both",realize:(_f,h,i)=>position(through(h.value,i.value.source),i.value,false)})),
  deriveUnary({id:"course.indexed-opening",input:opened,out,assign:{kind:literal("date-start")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"course.continues-from-index",left:opened,right:onward,out,assign:{kind:literal("date-start")},selectedInputs:"both",realize:(_f,t,m)=>{
   const v=t.value,source=through(v.lexicalSource!,m.value),range=source.range,schedule={...v.schedule,sourceRanges:[range]};
   return {...v,lexicalSource:source,range,schedule,origins:[...v.origins,m.value.first],daughters:v.daughters?.map(d=>({...d,value:schedule,sourceRange:range,argument:{...d.argument,span:range,text:source.text}}))};
  }})
 ];
}
const determined=boundedPort<Precision,Index&Unit>("course.determined-indexed-period",precision);

/** Inclusive final indexed day/week; a lone closing never supplies an opening. */
export function indexedEndRule<T extends {source:Source}>(head:Port<{kind:TimingAtom;inclusiveBound:boolean},T>,out:Port<{readonly kind:TimingAtom},TimeValue>){
 return deriveBinary({id:"course.end-at-index",left:head,right:namedPeriod,out,leftRequires:[is(slot(head,"kind"),"date-end"),is(slot(head,"inclusiveBound"),true)],rightRequires:[is(slot(namedPeriod,"precision"),"point")],assign:{kind:literal("date-end")},selectedInputs:"both",realize:(_f,g,p):TimeValue=>{
   const source=through(g.value.source,p.value.source),range=source.range,schedule={sourceRanges:[range]};
   return {lexicalSource:source,range,schedule,slots:TimeSlot.End,origins:[g.value.source.first,p.value.source.first,p.value.source.last],
    calendarRestriction:{courseEnd:civilDayEdge(asWindow(p.value).end),localRanges:[range],evidence:[{rule:"course.end-at-index",kind:"course-boundary",ranges:[range]}]},
    daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:source.text,span:range,authoredPhrase:true}}]};
  }});
}
