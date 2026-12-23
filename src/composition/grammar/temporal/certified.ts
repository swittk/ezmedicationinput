import {eventGrammar,bareEvent,governedEvent} from "./events";
import {originalFact} from "../../original-source";
import {publishMeasuredMember} from "../program/completion";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {agree,is,type Lexeme} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import type {CompositionMember} from "../../domain";
import {measuredMemberPort,negativeLicense,ownerOccurrence,flag,type MeasuredFrontier} from "../action/certified";
import {sourceOf} from "../action/head-source";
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

type TK="clock"|"event"|"weekday"|"cadence";
const kinds=oneOf("clock","event","weekday","cadence"),yes=oneOf(true),period=oneOf("period");
interface TF{readonly kind:TK}
type Single={readonly original:true};
interface Period{readonly kind:"period"; readonly precision:"point"|"range"}
const precision=oneOf("point","range");
interface NumberValue{readonly n:number;readonly high?:number;readonly source:SourceOf}
interface PeriodValue{readonly unit:FhirPeriodUnit;readonly source:SourceOf}
const finiteTime=boundedPort<TF,TimeValue>("time.lexical-position",{kind:kinds},{lexical:"unit"});
const position=boundedPort<TF,TimeValue>("time.intrinsic-position",{kind:kinds});
const hour=boundedPort<Single,SourceOf>("time.twelve-hour-operand",{original:yes},{lexical:"unit"});
const meridiem=boundedPort<Single,SourceOf>("time.meridiem",{original:yes},{lexical:"unit"});
const governor=boundedPort<TF,SourceOf>("time.position-governor",{kind:kinds},{lexical:"unit"});
const barePeriod=boundedPort<Period,TimeValue>("time.lexical-period",{kind:period,precision},{lexical:"unit"});
const unit=boundedPort<Single,PeriodValue>("time.unit-nominal",{original:yes},{lexical:"unit"});
const number=boundedPort<Pick<Period,"precision">,NumberValue>("time.positive-cardinal",{precision},{lexical:"unit"});
const every=boundedPort<Single,SourceOf>("time.period-governor",{original:yes},{lexical:"unit"});
const times=boundedPort<Single,SourceOf>("time.frequency-classifier",{original:yes},{lexical:"unit"});
const exactCount=boundedPort<Single,NumberValue>("time.simple-frequency",{original:yes},{lexical:"unit"});
const measuredDuration=boundedPort<Pick<Period,"precision">,TimeValue>("time.measured-period",{precision});
const count=boundedPort<Single,NumberValue>("time.frequency-numerator",{original:yes});
export const periodPort=boundedPort<Period,TimeValue>("time.period-only",{kind:period,precision});
export const certifiedTimePort=boundedPort<TF,TimeValue>("time.standing-expression",{kind:kinds});
export interface TimedFrontier extends MeasuredFrontier{readonly timing:TK}
export const timedMeasuredMemberPort=boundedPort<TimedFrontier,CompositionMember>("time.measured-holder",{
 kind:oneOf("measured"),before:flag,after:flag,owner:ownerOccurrence,negative:negativeLicense,timing:kinds});
function time(source:SourceOf,s:HpsgScheduleFeature,clock?:string):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};return {range,slots:timeSlots(s),schedule,origins:[source.first,source.last],
  ...(clock?{daughters:[{value:schedule,sourceRange:range,argument:{role:Role.Time,normalized:clock,span:range,text:source.text}}]}:{})};
}
const combined=(a:SourceOf,b:SourceOf):SourceOf=>({...a,last:b.last,range:{start:a.range.start,end:b.range.end},
 text:a.input.slice(a.range.start,b.range.end)});
const endpoint=(a:TimeValue,s:SourceOf,prefix:boolean):TimeValue=>({...a,
 range:{start:prefix?s.range.start:a.range.start,end:prefix?a.range.end:s.range.end},
 origins:prefix?[s.first,...a.origins]:[...a.origins,s.first]});
function interval(n:number,unit:FhirPeriodUnit,high?:number):HpsgScheduleFeature {
 if(high===undefined)return buildPeriodScheduleFeature(n,unit);
 const r=normalizePeriodRange(n,high,unit);return {period:r.low,periodMax:r.high,periodUnit:r.unit,frequency:1};
}
function frequency(c:NumberValue,t:TimeValue,prefix:boolean):TimeValue{
 const scope=endpoint(t,c.source,prefix),schedule={...scope.schedule,frequency:c.n,timingCode:undefined,sourceRanges:[scope.range]};return {...scope,schedule};
}
export function certifiedTimeReceipts(ctx:CompositionSourceContext):Lexeme<any>[]{
 const out:Lexeme<any>[]=[...eventGrammar.lexicalReceipts(ctx)],src=sourceOf(ctx),{tokens,limit}=ctx;const single={original:true as const};
 for(let i=0;i<limit;i++){
  const t=tokens[i],w=normalizeTokenLower(t),s=src("time-vocabulary",i,i+1);
  const point=parseClockToken(t),event=EVENT_TIMING_TOKENS[w],weekday=getDayOfWeekMeaning(t);
  // Only matching whole registered forms are emitted. Wider vocabulary forms
  // require the declared lexical maximum, not a truncated point or clipped daypart.
  const h=point ? Number(point.value.slice(0,2)) : t.value;
  if(h!==undefined && h>=1 && h<=12 && (point ? !point.explicitMeridiem : /^[0-9]{1,2}$/.test(w) && !t.derived))
    out.push(originalFact(ctx,hour,i,i+1,single,t,s));
  if(MERIDIEM_TOKENS.has(w))out.push(originalFact(ctx,meridiem,i,i+1,single,t,s));
  if(point?.tokens.length===1)out.push(originalFact(ctx,finiteTime,i,i+1,{kind:"clock"},t,time(s,{timeOfDay:[point.value]},point.value)));
  if(weekday?.length)out.push(originalFact(ctx,finiteTime,i,i+1,{kind:"weekday"},t,time(s,{dayOfWeek:weekday})));
  const adv=mapFrequencyAdverb(w),compact=compactIntervalParts(w),periodUnit=compact && mapIntervalUnit(compact.unitSurface);
  if(adv || compact && periodUnit)out.push(originalFact(ctx,barePeriod,i,i+1,{kind:"period",precision:!adv&&compact?.periodMax!==undefined?"range":"point"},t,
    time(s,adv?buildPeriodScheduleFeature(1,adv):interval(compact!.period,periodUnit!,compact!.periodMax))));
  const timing=t.annotations?.timingAbbreviation??TIMING_ABBREVIATIONS[w];
  if(timing && !adv && !compact && (!event || timing.frequency!==undefined || timing.period!==undefined))
   out.push(originalFact(ctx,finiteTime,i,i+1,{kind:"cadence"},t,time(s,{frequency:timing.frequency,frequencyMax:timing.frequencyMax,
     period:timing.period,periodUnit:timing.periodUnit,when:timing.when,timingCode:timing.code})));
  const rel=resolveActionRelationSurface(w),clk=CLOCK_LEAD_TOKENS.has(w);
  if(clk)out.push(originalFact(ctx,governor,i,i+1,{kind:"clock"},t,s));
  if(clk || EVENT_PREPOSITIONS.has(w) && rel!==AdviceRelation.Before && rel!==AdviceRelation.After && rel!==AdviceRelation.With)
    out.push(originalFact(ctx,governor,i,i+1,{kind:"event"},t,s));
  if(rel===AdviceRelation.In||rel===AdviceRelation.On)out.push(originalFact(ctx,governor,i,i+1,{kind:"weekday"},t,s));
  const per=mapIntervalUnit(w),n=exactCountCardinalValue(t),simple=FREQUENCY_SIMPLE_WORDS[w];
  if(per)out.push(originalFact(ctx,unit,i,i+1,single,t,{unit:per,source:s}));
  if(n && n>0)out.push(originalFact(ctx,number,i,i+1,{precision:"point"},t,{n,source:s}));
  else if(t.low!==undefined&&t.low>0&&t.high!==undefined&&t.high>=t.low)
   out.push(originalFact(ctx,number,i,i+1,{precision:"range"},t,{n:t.low,high:t.high,source:s}));
  if(simple)out.push(originalFact(ctx,exactCount,i,i+1,single,t,{n:simple,source:s}));
  if(EVERY_INTERVAL_TOKENS.has(w))out.push(originalFact(ctx,every,i,i+1,single,t,s));
  if(FREQUENCY_TIMES_WORDS.has(w))out.push(originalFact(ctx,times,i,i+1,single,t,s));
 }
 return out;
}
export const certifiedTemporalGrammar:GrammarFamily={
 lexicalPorts:[...eventGrammar.lexicalPorts,finiteTime,hour,meridiem,governor,barePeriod,unit,number,every,times,exactCount],lexicalReceipts:certifiedTimeReceipts,
 phraseRules:[...eventGrammar.phraseRules,publishMeasuredMember(timedMeasuredMemberPort),
  deriveUnary({id:"time.intrinsic-event",input:bareEvent,out:position,assign:{kind:literal("event")},realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.related-event",input:governedEvent,out:certifiedTimePort,assign:{kind:literal("event")},realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.original-position",input:finiteTime,out:position,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value}),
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
  deriveBinary({id:"time.positive-holder-postposed",left:measuredMemberPort,right:certifiedTimePort,out:timedMeasuredMemberPort,
   leftRequires:[is(slot(measuredMemberPort,"after"),true)],assign:{kind:fromLeft("kind"),before:fromLeft("before"),after:fromLeft("after"),owner:fromLeft("owner"),negative:fromLeft("negative"),timing:fromRight("kind")},
   realize:(_f,m,t)=>realizeOwnedTime(m.value,t.value,m.value.administration!.owner,"administration")}),
  deriveBinary({id:"time.positive-holder-fronted",left:certifiedTimePort,right:measuredMemberPort,out:timedMeasuredMemberPort,
   rightRequires:[is(slot(measuredMemberPort,"before"),true)],assign:{kind:fromRight("kind"),before:fromRight("before"),after:fromRight("after"),owner:fromRight("owner"),negative:fromRight("negative"),timing:fromLeft("kind")},
   realize:(_f,t,m)=>realizeOwnedTime(m.value,t.value,m.value.administration!.owner,"administration")})
 ]};
