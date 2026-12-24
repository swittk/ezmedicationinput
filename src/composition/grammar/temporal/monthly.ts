import {indexedHeadingEdge} from "./section-domain";
import {authenticOrdinal,treatmentPositionRules} from "./treatment-position";
import type {UnitBasis} from "./period-port";
import {localizedFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,literal,oneOf,slot,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is,type Port,type RegisteredRule} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {clinicalSourceRegion} from "../program/source-region";
import {originalTimeWord,tokenReading} from "./word-ports";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {TimeValue} from "./values";
import {timeSlots} from "./values";
import type {TimingAtom} from "./intersection";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {AdviceArgumentRole,FhirPeriodUnit,type FhirDayOfWeek} from "../../../types";
import {referenceIsoDate} from "../../../date-interpretation";
import {buildPeriodScheduleFeature} from "../../../hpsg/timing-lexicon";
import {getMedicationLexerLocalePack,type MonthlyCalendarLexicon} from "../../../lexer/locale";
import {objectEntries} from "../../../utils/object";
import {number as nativeNumber,type NumberValue} from "../quantity/number-ports";
import {interval} from "../quantity/interval";
import {periodMultiplier} from "./period-multiplier";
type None=Record<never,never>;type Orig={readonly original:true};type Ordinal=-1|1|2|3|4|5;
type Selection={source:Source;weekday?:FhirDayOfWeek;ordinal?:Ordinal;reference?:string;days?:number};
const flag=oneOf(true,false);
type OriginalOrdinal={value:number;withinMonth:boolean;interval:boolean};
const ordinal=originalTimeWord<{withinMonth:boolean;interval:boolean},{n:number;source:Source},OriginalOrdinal>("calendar.ordinal-atom",
 {withinMonth:flag,interval:flag},tokenReading("ordinalPosition"),{withinMonth:lexRead("row","withinMonth"),interval:lexRead("row","interval")},(o,source)=>({n:o.value,source})).port;
interface DayMembership {days:number;source:Source}
const dates=boundedPort<None,DayMembership>("calendar.day-numbers",{});
function dayMembership(v:NumberValue):DayMembership{
 const first=v.value??v.range!.low,last=v.value??v.range!.high;let days=0;
 for(let i=first;i<=last;i++)days|=1<<(i-1);
 return {days,source:v.source};
}
const none={};function words(id:string,rows:readonly (readonly string[])[]){
 return originalTimeWord<None,Source,readonly string[]>(id,{},lexicalVocabulary(rows,r=>r,tokenText<Token>("lower")),{},(_r,s)=>s).port;
}
const positiveWord=boundedPort<None,{n:Ordinal;source:Source}>("calendar.selected-ordinal",none);
const determined=boundedPort<None,{n:Ordinal;source:Source}>("calendar.determined-ordinal",none);
const postOrdinal=boundedPort<None,{n:Ordinal;source:Source}>("calendar.postposed-ordinal",none);
const set=boundedPort<None,{source:Source;days:number}>("calendar.named-day-set",none);
const ordDay=boundedPort<None,Selection>("calendar.ordinal-weekday",none);
const selected=boundedPort<None,Selection>("calendar.original-membership",none);
const phrase=boundedPort<None,TimeValue>("calendar.qualified-membership",none);

// A numbered ordinal AFTER a weekday needs an overt ordinal classifier.
const nword=boundedPort<None,{n:Ordinal;source:Source}>("calendar.ordinal-number",{});
const through=(a:Source,b:Source):Source=>({...a,last:b.last,range:{start:a.range.start,end:b.range.end},text:a.input.slice(a.range.start,b.range.end)});
function receipt(source:Source,s:HpsgScheduleFeature):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};return {range,lexicalSource:source,slots:timeSlots(s),schedule,origins:[source.first,source.last],
  daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,span:range,text:source.text}}]};
}
const weekdays:Record<FhirDayOfWeek,number>={sun:0,mon:1,tue:2,wed:3,thu:4,fri:5,sat:6};
function firstDate(weekday:FhirDayOfWeek,ordinal:Ordinal,reference?:string){
 const min=referenceIsoDate(reference?{referenceDate:reference}:undefined),from=new Date(min+"T00:00:00Z"),target=weekdays[weekday];
 // A fifth weekday can be absent from an entire month. Omit that month,
 // never roll the fifth occurrence into next month's first occurrence.
 for(let m=from.getUTCMonth();;m++){const a=new Date(Date.UTC(from.getUTCFullYear(),m,1)),z=new Date(Date.UTC(from.getUTCFullYear(),m+1,0)),
  d=ordinal===-1?z.getUTCDate()-(7+z.getUTCDay()-target)%7:1+(7+target-a.getUTCDay())%7+(ordinal-1)*7;
  if(d>z.getUTCDate())continue;a.setUTCDate(d);const iso=a.toISOString().slice(0,10);if(iso>=min)return iso;}
}
function complete(s:Selection,full:Source):TimeValue{
 if(s.days!==undefined){const days:number[]=[];for(let i=0;i<31;i++)if(s.days&(1<<i))days.push(i+1);return {...receipt(full,{dayOfMonth:days}),defaultCadence:{frequency:1,period:1,periodUnit:FhirPeriodUnit.Day}};}
 return {...receipt(full,{dayOfWeek:[s.weekday!],weekdayOrdinal:s.ordinal!}),
   calendarBasis:{cadence:buildPeriodScheduleFeature(1,FhirPeriodUnit.Month),firstDate:firstDate(s.weekday!,s.ordinal!,s.reference)}};
}
function ordered(o:{n:Ordinal;source:Source},d:TimeValue,pre:boolean):Selection{
 const w=d.lexicalSource!;return {source:pre?through(o.source,w):through(w,o.source),weekday:d.schedule.dayOfWeek![0],ordinal:o.n,reference:w.first.annotations?.calendarReference};
}
export function monthlyFamily(out:Port<{readonly kind:TimingAtom},TimeValue>,weekday:Port<{readonly kind:TimingAtom;single:boolean},TimeValue>,
 every:Port<Orig,Source>,
 governor:Port<{readonly kind:TimingAtom},Source>,civilUnits:Port<{original:true;basis:UnitBasis},{unit:FhirPeriodUnit;source:Source}>):GrammarFamily{
 const configure=(original?:MonthlyCalendarLexicon):GrammarFamily=>{
 const pack=original??{},indexHeadingDelimiter=indexedHeadingEdge(original);
 const articles=words("calendar.ordinal-article",pack.ordinalArticles??[]),head=words("calendar.day-set-head",pack.dayHeads??[]),
  scope=words("calendar.monthly-frame",pack.monthFrames??[]),nth=words("calendar.postordinal-marker",pack.postOrdinalMarker??[]),
  marker=words("course.unit-index-marker",pack.unitOrdinalMarker??[]),last=words("calendar.last-postposition",pack.postLast??[]);
 const rows=objectEntries(pack.ordinalWords??{}).map(([word,value])=>({word,value,positive:Number.isSafeInteger(value)&&value>0,withinMonth:value===-1||(Number.isInteger(value)&&value>=1&&value<=5),interval:Number.isSafeInteger(value)&&value>1}));
 const namedOrdinal=originalTimeWord<{withinMonth:boolean;interval:boolean;positive:boolean},{n:number;source:Source},typeof rows[number]>("calendar.named-ordinal",
  {withinMonth:flag,interval:flag,positive:flag},lexicalVocabulary(rows,r=>[r.word],tokenText<Token>("grammarText","lower")), {positive:lexRead("row","positive"),withinMonth:lexRead("row","withinMonth"),interval:lexRead("row","interval")},(r,source)=>({n:r.value,source})).port;
 const enclosed={fromRegion:clinicalSourceRegion.withStarts(head).prefix};
 const ops:RegisteredRule[]=[
  ...treatmentPositionRules(out,civilUnits,marker,articles,governor,indexHeadingDelimiter),
  deriveUnary({id:"course.original-positional-index",input:ordinal,out:authenticOrdinal,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"course.original-named-index",input:namedOrdinal,out:authenticOrdinal,requires:[is(slot(namedOrdinal,"positive"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"calendar.numeric-day-members",input:nativeNumber,out:dates,requires:[is(slot(nativeNumber,"positive"),true),is(slot(nativeNumber,"integral"),"yes")],atMost:{lower:"upperEndpoint",upper:31},assign:{},selectedInputs:"left",realize:(_f,n)=>dayMembership(n.value)}),
  deriveUnary({id:"calendar.ordered-day-members",input:interval,out:dates,requires:[is(slot(interval,"positive"),true),is(slot(interval,"integral"),"yes"),is(slot(interval,"kind"),"number"),is(slot(interval,"tailUnscaled"),true)],atMost:{lower:{op:"divide",left:"tailNumerator",right:"tailDenominator"},upper:31},assign:{},selectedInputs:"left",realize:(_f,n)=>dayMembership(n.value)}),
  deriveUnary({id:"calendar.monthly-position-value",input:nativeNumber,out:nword,requires:[is(slot(nativeNumber,"positive"),true),is(slot(nativeNumber,"integral"),"yes"),is(slot(nativeNumber,"precision"),"point")],atMost:{lower:"upperEndpoint",upper:5},assign:{},selectedInputs:"left",realize:(_f,n)=>({n:n.value.value! as Ordinal,source:n.value.source})}),
  ...[ordinal,namedOrdinal].map((o,i)=>deriveUnary({id:"calendar.ordinal-position/"+i,input:o,out:positiveWord,requires:[is(slot(o,"withinMonth"),true)],assign:{},selectedInputs:"left",
   realize:(_f,v)=>({n:v.value.n as Ordinal,source:v.value.source})})),
  deriveBinary({id:"calendar.determined-ordinal",left:articles,right:positiveWord,out:determined,assign:{},selectedInputs:"both",
   realize:(_f,a,n)=>({n:n.value.n,source:through(a.value,n.value.source)})}),
  deriveBinary({id:"calendar.postposition-number",left:nth,right:nword,out:postOrdinal,assign:{},selectedInputs:"both",
   realize:(_f,h,n)=>({n:n.value.n,source:through(h.value,n.value.source)})}),
  deriveUnary({id:"calendar.postposition-last",input:last,out:postOrdinal,assign:{},selectedInputs:"left",realize:(_f,n)=>({n:-1 as const,source:n.value})}),
  ...[positiveWord,determined].map((p,i)=>deriveBinary({id:"calendar.preposed-ordinal/"+i,left:p,right:weekday,out:ordDay,rightRequires:[is(slot(weekday,"single"),true)],
   assign:{},selectedInputs:"both",realize:(_f,n,d)=>ordered(n.value,d.value,true)})),
  deriveBinary({id:"calendar.postposed-ordinal",left:weekday,right:postOrdinal,out:ordDay,leftRequires:[is(slot(weekday,"single"),true)],assign:{},
   selectedInputs:"both",realize:(_f,d,n)=>ordered(n.value,d.value,false)}),
  deriveBinary({id:"calendar.day-set",left:head,right:dates,out:set,...enclosed,assign:{},selectedInputs:"both",
   realize:(_f,h,n)=>({source:through(h.value,n.value.source),days:n.value.days})}),
  deriveUnary({id:"calendar.monthly-day-members",input:set,out:selected,assign:{},selectedInputs:"left",realize:(_f,s)=>s.value}),
  deriveUnary({id:"calendar.monthly-weekday-member",input:ordDay,out:selected,assign:{},selectedInputs:"left",realize:(_f,s)=>s.value}),
  deriveBinary({id:"calendar.monthly-qualification",left:selected,right:scope,out:phrase,assign:{},selectedInputs:"both",
   realize:(_f,s,h)=>complete(s.value,through(s.value.source,h.value))}),
  deriveUnary({id:"calendar.qualified-member",input:phrase,out,assign:{kind:literal("calendar-member")},selectedInputs:"left",realize:(_f,s)=>s.value}),
  deriveBinary({id:"calendar.member-governor",left:governor,right:phrase,out,assign:{kind:literal("calendar-member")},selectedInputs:"both",
   realize:(_f,h,s)=>({...receipt(through(h.value,s.value.lexicalSource!),s.value.schedule),defaultCadence:s.value.defaultCadence,calendarBasis:s.value.calendarBasis})}),
  ...[ordinal,namedOrdinal].map((o,i)=>deriveBinary({id:"time.interval-ordinal/"+i,left:every,right:o,out:periodMultiplier,rightRequires:[is(slot(o,"interval"),true)],assign:{nonunitStride:literal(true)},selectedInputs:"both",
   realize:(_f,h,n)=>({source:through(h.value,n.value.source),n:n.value.n})})),

 ];return {lexicalPorts:[indexHeadingDelimiter,ordinal,namedOrdinal,articles,head,scope,nth,marker,last],phraseRules:ops};
 };
 return localizedFamily(()=>configure(),{byLocale:true,catalogKeys:[],using:opts=>configure(getMedicationLexerLocalePack(opts.locale!)?.monthlyCalendar)});
}
