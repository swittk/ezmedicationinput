import {standingTime,temporalIntersection,type TimingAtom} from "./intersection";
import {eventGrammar,bareEvent,governedEvent} from "./events";
import {originalTimeWord} from "./word-ports";
import {publishMeasuredMember} from "../program/completion";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {agree,is,type Lexeme} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import type {CompositionMember} from "../../domain";
import {measuredMemberPort,negativeLicense,ownerOccurrence,flag,type MeasuredFrontier} from "../action/certified";
import type {Source as SourceOf} from "../action/terms";
import {normalizeTokenLower,parseClockToken,MERIDIEM_TOKENS,CLOCK_LEAD_TOKENS,EVENT_PREPOSITIONS} from "../../../hpsg/lexical-classes";
import {mapFrequencyAdverb,buildPeriodScheduleFeature,EVERY_INTERVAL_TOKENS,FREQUENCY_SIMPLE_WORDS,FREQUENCY_TIMES_WORDS} from "../../../hpsg/timing-lexicon";
import {exactCountCardinalValue} from "../../../hpsg/occurrence-quantity-lexicon";
import {TIMING_ABBREVIATIONS,EVENT_TIMING_TOKENS} from "../../../maps";
import {compactIntervalParts,mapIntervalUnit,normalizePeriodRange} from "../../../timing-period";
import {getDayOfWeekMeaning} from "../../../lexer/meaning";
import {resolveActionRelationSurface} from "../../../relation-terminology";
import {AdviceArgumentRole as Role,AdviceRelation,type FhirPeriodUnit} from "../../../types";
import {timeSlots,type TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {realizeOwnedTime} from "./owned-time";

type TK=TimingAtom;
const kinds=oneOf("clock","event","weekday","cadence","anchored-cadence"),yes=oneOf(true),period=oneOf("period");
interface TF{readonly kind:TK}
type Single={readonly original:true};
interface Period{readonly kind:"period"; readonly precision:"point"|"range"}
const precision=oneOf("point","range");
interface NumberValue{readonly n:number;readonly high?:number;readonly source:SourceOf}
interface PeriodValue{readonly unit:FhirPeriodUnit;readonly source:SourceOf}
const position=boundedPort<TF,TimeValue>("time.intrinsic-position",{kind:kinds});
const governor=boundedPort<TF,SourceOf>("time.position-governor",{kind:kinds});
const singleton={original:true as const};
const identity=(_row:true,s:SourceOf)=>({facet:singleton,value:s});
const clockSource=originalTimeWord<TF,TimeValue,string>("time.original-clock",{kind:kinds},t=>{
 const p=parseClockToken(t);return p?.tokens.length===1?p.value:undefined;
},(v,s)=>({facet:{kind:"clock"},value:time(s,{timeOfDay:[v]},v)}));
const weekdaySource=originalTimeWord<TF,TimeValue,NonNullable<ReturnType<typeof getDayOfWeekMeaning>>>("time.original-weekday",{kind:kinds},
 t=>{const d=getDayOfWeekMeaning(t);return d?.length?d:undefined;},(v,s)=>({facet:{kind:"weekday"},value:time(s,{dayOfWeek:v})}));
const cadenceSource=originalTimeWord<TF,TimeValue,HpsgScheduleFeature>("time.original-abbreviation",{kind:kinds},t=>{
 const w=normalizeTokenLower(t),d=t.annotations?.timingAbbreviation??TIMING_ABBREVIATIONS[w];
 if(!d||mapFrequencyAdverb(w)||compactIntervalParts(w)||EVENT_TIMING_TOKENS[w]&&d.frequency===undefined&&d.period===undefined)return;
 return {frequency:d.frequency,frequencyMax:d.frequencyMax,period:d.period,periodUnit:d.periodUnit,when:d.when,timingCode:d.code};
},(v,s)=>({facet:{kind:v.when?.length?"anchored-cadence":"cadence"},value:time(s,v)}));
const hourSource=originalTimeWord<Single,SourceOf,true>("time.twelve-hour-operand",{original:yes},t=>{
 const p=parseClockToken(t),w=normalizeTokenLower(t),h=p?Number(p.value.slice(0,2)):t.value;
 return h!==undefined&&h>=1&&h<=12&&(p?!p.explicitMeridiem:/^[0-9]{1,2}$/.test(w)&&!t.derived)?true:undefined;
},identity);
const meridiemSource=originalTimeWord<Single,SourceOf,true>("time.meridiem",{original:yes},t=>MERIDIEM_TOKENS.has(normalizeTokenLower(t))?true:undefined,identity);
const governors=(["clock","event","weekday"] as const).map(kind=>originalTimeWord<TF,SourceOf,true>("time.governor."+kind,{kind:kinds},t=>{
 const w=normalizeTokenLower(t),clk=CLOCK_LEAD_TOKENS.has(w),rel=resolveActionRelationSurface(w);
 const eligible=kind==="clock"?clk:kind==="weekday"?rel===AdviceRelation.In||rel===AdviceRelation.On:
  clk||EVENT_PREPOSITIONS.has(w)&&rel!==AdviceRelation.Before&&rel!==AdviceRelation.After&&rel!==AdviceRelation.With;
 return eligible?true:undefined;
},(_v,s)=>({facet:{kind},value:s})));
const periodSource=originalTimeWord<Period,TimeValue,HpsgScheduleFeature>("time.lexical-period",{kind:period,precision},t=>{
 const w=normalizeTokenLower(t),a=mapFrequencyAdverb(w);if(a)return buildPeriodScheduleFeature(1,a);
 const c=compactIntervalParts(w),u=c&&mapIntervalUnit(c.unitSurface);return c&&u?interval(c.period,u,c.periodMax):undefined;
},(v,s)=>({facet:{kind:"period",precision:v.periodMax!==undefined?"range":"point"},value:time(s,v)}));
const unitSource=originalTimeWord<Single,PeriodValue,FhirPeriodUnit>("time.unit-nominal",{original:yes},t=>mapIntervalUnit(normalizeTokenLower(t)),
 (unit,source)=>({facet:singleton,value:{unit,source}}));
type Numeric=Pick<NumberValue,"n"|"high">;
const numberSource=originalTimeWord<Pick<Period,"precision">,NumberValue,Numeric>("time.positive-cardinal",{precision},t=>{
 const n=exactCountCardinalValue(t);if(n)return {n};
 if(t.low!==undefined&&t.low>0&&t.high!==undefined&&t.high>=t.low)return {n:t.low,high:t.high};
},(v,source)=>({facet:{precision:v.high===undefined?"point":"range"},value:{...v,source}}));
const everySource=originalTimeWord<Single,SourceOf,true>("time.period-governor",{original:yes},t=>EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(t))?true:undefined,identity);
const timesSource=originalTimeWord<Single,SourceOf,true>("time.frequency-classifier",{original:yes},t=>FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(t))?true:undefined,identity);
const exactSource=originalTimeWord<Single,NumberValue,number>("time.simple-frequency",{original:yes},t=>FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(t)]||undefined,
 (n,source)=>({facet:singleton,value:{n,source}}));
const positions=[clockSource,weekdaySource,cadenceSource];
const sources=[...positions,hourSource,meridiemSource,...governors,periodSource,unitSource,numberSource,everySource,timesSource,exactSource];
const hour=hourSource.port,meridiem=meridiemSource.port,barePeriod=periodSource.port,unit=unitSource.port,number=numberSource.port,
 every=everySource.port,times=timesSource.port,exactCount=exactSource.port;
const measuredDuration=boundedPort<Pick<Period,"precision">,TimeValue>("time.measured-period",{precision});
const count=boundedPort<Single,NumberValue>("time.frequency-numerator",{original:yes});
export const periodPort=boundedPort<Period,TimeValue>("time.period-only",{kind:period,precision});
export const certifiedTimePort=boundedPort<TF,TimeValue>("time.standing-expression",{kind:kinds});
export type TimedFrontier=MeasuredFrontier;
export const timedMeasuredMemberPort=boundedPort<TimedFrontier,CompositionMember>("time.measured-holder",{
 kind:oneOf("measured"),before:flag,after:flag,owner:ownerOccurrence,negative:negativeLicense});
function time(source:SourceOf,s:HpsgScheduleFeature,clock?:string):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};return {range,slots:timeSlots(s),schedule,origins:[source.first,source.last],
  daughters:[{value:schedule,sourceRange:range,argument:{role:Role.Time,normalized:clock,span:range,text:source.text}}]};
}
const combined=(a:SourceOf,b:SourceOf):SourceOf=>({...a,last:b.last,range:{start:a.range.start,end:b.range.end},
 text:a.input.slice(a.range.start,b.range.end)});
function endpoint(a:TimeValue,s:SourceOf,prefix:boolean):TimeValue{
 const range={start:prefix?s.range.start:a.range.start,end:prefix?a.range.end:s.range.end};
 const schedule={...a.schedule,sourceRanges:[range]};
 return {...a,range,schedule,origins:prefix?[s.first,...a.origins]:[...a.origins,s.first],
  daughters:a.daughters?.map(d=>({value:schedule,sourceRange:range,argument:{...d.argument,text:s.input.slice(range.start,range.end),span:range}}))};
}
function interval(n:number,unit:FhirPeriodUnit,high?:number):HpsgScheduleFeature {
 if(high===undefined)return buildPeriodScheduleFeature(n,unit);
 const r=normalizePeriodRange(n,high,unit);return {period:r.low,periodMax:r.high,periodUnit:r.unit,frequency:1};
}
function frequency(c:NumberValue,t:TimeValue,prefix:boolean):TimeValue{
 const scope=endpoint(t,c.source,prefix),schedule={...scope.schedule,frequency:c.n,timingCode:undefined,sourceRanges:[scope.range]};return {...scope,schedule,daughters:scope.daughters?.map(d=>({...d,value:schedule}))};
}
export const certifiedTemporalGrammar:GrammarFamily={
 lexicalPorts:[...eventGrammar.lexicalPorts,...sources.map(s=>s.port)],
 phraseRules:[...eventGrammar.phraseRules,...temporalIntersection(certifiedTimePort),publishMeasuredMember(timedMeasuredMemberPort),
  deriveUnary({id:"time.intrinsic-event",input:bareEvent,out:position,assign:{kind:literal("event")},realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.related-event",input:governedEvent,out:certifiedTimePort,assign:{kind:literal("event")},realize:(_f,t)=>t.value}),
  ...positions.map(s=>deriveUnary({id:"time.position/"+s.port.id,input:s.port,out:position,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value})),
  ...governors.map(s=>deriveUnary({id:"time.governor/"+s.port.id,input:s.port,out:governor,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value})),
  deriveBinary({id:"time.clock-meridiem",left:hour,right:meridiem,out:position,assign:{kind:literal("clock")},
   realize:(_f,h,m)=>{const c=parseClockToken(h.value.first,m.value.first)!;return time(combined(h.value,m.value),{timeOfDay:[c.value]},c.value);}}),
  deriveUnary({id:"time.selected-bare-position",input:position,out:certifiedTimePort,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.position-selection",left:governor,right:position,out:certifiedTimePort,
   unify:[agree(slot(governor,"kind"),slot(position,"kind"))],assign:{kind:fromRight("kind")},realize:(_f,l,r)=>endpoint(r.value,l.value,true)}),
  deriveUnary({id:"time.standing-period",input:barePeriod,out:periodPort,assign:{kind:fromLeft("kind"),precision:fromLeft("precision")},realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.interval-quantity",left:number,right:unit,out:measuredDuration,assign:{precision:fromLeft("precision")},
   realize:(_f,n,u)=>time(combined(n.value.source,u.value.source),interval(n.value.n,u.value.unit,n.value.high))}),
  deriveBinary({id:"time.period-of-unit",left:every,right:unit,out:periodPort,assign:{kind:literal("period"),precision:literal("point")},
   realize:(_f,g,u)=>time(combined(g.value,u.value.source),buildPeriodScheduleFeature(1,u.value.unit))}),
  deriveBinary({id:"time.period-of-measure",left:every,right:measuredDuration,out:periodPort,assign:{kind:literal("period"),precision:fromRight("precision")},
   realize:(_f,g,u)=>endpoint(u.value,g.value,true)}),
  deriveUnary({id:"time.absolute-period",input:periodPort,out:certifiedTimePort,assign:{kind:literal("cadence")},realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.single-word-frequency",input:exactCount,out:count,assign:{original:literal(true)},realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.classified-frequency",left:number,right:times,out:count,leftRequires:[is(slot(number,"precision"),"point")],assign:{original:literal(true)},
   realize:(_f,n,t)=>({n:n.value.n,source:combined(n.value.source,t.value)})}),
  deriveBinary({id:"time.frequency-per-period",left:count,right:periodPort,out:certifiedTimePort,assign:{kind:literal("cadence")},
   realize:(_f,n,t)=>frequency(n.value,t.value,true)}),
  deriveBinary({id:"time.period-with-frequency",left:periodPort,right:count,out:certifiedTimePort,assign:{kind:literal("cadence")},
   realize:(_f,t,n)=>frequency(n.value,t.value,false)}),
  deriveBinary({id:"time.positive-holder-postposed",left:measuredMemberPort,right:standingTime,out:timedMeasuredMemberPort,
   leftRequires:[is(slot(measuredMemberPort,"after"),true)],assign:{kind:fromLeft("kind"),before:fromLeft("before"),after:fromLeft("after"),owner:fromLeft("owner"),negative:fromLeft("negative")},
   realize:(_f,m,t)=>realizeOwnedTime(m.value,t.value,m.value.administration!.owner,"administration")}),
  deriveBinary({id:"time.positive-holder-fronted",left:standingTime,right:measuredMemberPort,out:timedMeasuredMemberPort,
   rightRequires:[is(slot(measuredMemberPort,"before"),true)],assign:{kind:fromRight("kind"),before:fromRight("before"),after:fromRight("after"),owner:fromRight("owner"),negative:fromRight("negative")},
   realize:(_f,t,m)=>realizeOwnedTime(m.value,t.value,m.value.administration!.owner,"administration")})
 ]};
