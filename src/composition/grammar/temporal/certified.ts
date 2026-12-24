import {eventOccurrenceRules} from "../nominal/event-occurrence";
import {unresolvedPhaseReview} from "./phase-reference";
import {successiveCivilDayRules} from "./successive-civil";
import {geometryDomain,civilHours,daypartClockRules,refinedCivilClock,type Geometry} from "./clock-domain";
import {complementSources,otherDayNounRules,contrastRules} from "../coordination/weekday-contrast";
import {definitePositionReference} from "./position-reference";
import {originalInstructionConceptForms} from "../../../instruction-concept-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {TIMING_ANAPHORA_PHRASES,previousTimeConcept} from "../../../hpsg/lexical-classes";
import {standingTime,roleEquations} from "./intersection";
import {civilClock,civilWindowGrammar} from "./civil-window";
import {originalMeridiemClock} from "./clock-meridiem";
import {isCivilFrequencyUnit} from "./values";
import {abbreviationCode,abbreviationFacet,corroboratedCadence} from "./cadence-gloss";
import originalTimeLexicon from "../../../hpsg/lexical-classes.json";
import {getMedicationLexerLocalePack} from "../../../lexer/locale";
import {lexicalVocabulary,tokenText,declaredLexical} from "../../bounded";
import type {Token} from "../../../parser-state";
import {localizedFamily} from "../../family";
import {originalWindow,eventWindowRules} from "./event-window";
import {inElapsedGovernor,orderOriginRules} from "./order-origin";
import {elapsedPointRules} from "./elapsed-point";
import {calendarOperands,calendarExceptionHead,calendarExclusion,universalCivilDay} from "./exception";
import {occurrenceCount as count,type OccurrenceCount as NumberValue} from "../quantity/occurrence-count";
import {durationLayout,type UnitBasis,unitBasis,type DurationFacet,treatmentCycleFamily} from "./treatment-cycle";
import {originalAdministrationReference} from "./administration-reference";
import {dependentRepeatRules} from "./dependent-repeat";
import {courseOutcomeFamily} from "./clinical-outcome";
import {eventBoundGovernors,eventBoundRules} from "./event-course-boundary";
import {absoluteDateGrammar} from "./absolute-date";
import {weeklyFamily} from "./weekly";
import {monthlyFamily} from "./monthly";
import {adjustmentHead,adjustmentRules} from "./regimen-adjustment";
import {positivePhaseRules} from "./positive-phase";
import {magnitude} from "../quantity/magnitude";
import {objectEntries} from "../../../utils/object";
import {packedCourseGovernors,courseBoundFamily,courseBoundOperator,singleVisit,singlePhrases} from "./course-bounds";
import {openActionTimeRules} from "./open-action";
import {temporalIntersection,type TimingAtom} from "./intersection";
import {registeredTimeLists} from "./homogeneous";
import {eventImmediacy,eventGrammar,bareEvent,governedEvent} from "./events";
import {lexWindow} from "../../lexical-equations";
import {wordWindow} from "../../../utils/lexical-window";
import {originalTimeWord,tokenReading,wordTable} from "./word-ports";
import {publishMeasuredMember} from "../program/completion";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft,fromRight,lexRead,lexConst,lexCase} from "../../bounded";
import {agree,is,isOneOf,type Lexeme} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import type {CompositionMember} from "../../domain";
import {unmarkedOccurrenceWord} from "./occurrence-adverb";
import {externalPrescriptionTime} from "./held-prescription";
import {selectedAddressLayout,timeAuthority,negativeLicense,flag,type MeasuredFrontier} from "../action/certified";
import type {Source as SourceOf} from "../action/terms";
import {INSTRUCTION_DURATION_UNITS,parseClockToken,CLOCK_LEAD_TOKENS,EVENT_PREPOSITIONS} from "../../../hpsg/lexical-classes";
import {buildPeriodScheduleFeature,EVERY_INTERVAL_TOKENS,FREQUENCY_CONNECTOR_WORDS,FREQUENCY_SIMPLE_WORDS,FREQUENCY_TIMES_WORDS} from "../../../hpsg/timing-lexicon";
import type {TokenAnnotations} from "../../../lexer/meaning";

import {INTERVAL_UNIT_TOKENS_DATA,mapIntervalUnit,normalizePeriodRange} from "../../../timing-period";

import {resolveActionRelationSurface,getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {AdviceArgumentRole as Role,AdviceRelation,FhirPeriodUnit,type ParseOptions} from "../../../types";
import {measuredClockRules} from "./measured-clock";
import {measuredIntervalTime,timeSlots,type TimeValue} from "./values";
import {cadenceTimeArgument} from "../../../hpsg/cadence-argument";
import {cadenceArgumentLabels} from "../../../locale-realization";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";


type TK=TimingAtom;
const kinds=oneOf("order-point","immediate","calendar-exception","clock","event","displaced-event","unindexed-event","weekday","periodic-calendar","calendar-member","cadence","anchored-cadence","course","count","limit","date-event","date-start","date-end"),yes=oneOf(true),period=oneOf("period");
interface TF{readonly kind:TK}
type Single={readonly original:true};
interface Period{readonly kind:"period"; readonly precision:"point"|"range"}
const precision=oneOf("point","range");
interface PeriodValue{readonly unit:FhirPeriodUnit;readonly source:SourceOf}
const position=boundedPort<TF&{governor:TimingAtom;geometry:Geometry},TimeValue>("time.intrinsic-position",{kind:kinds,governor:kinds,geometry:geometryDomain});
const located=boundedPort<TF&{geometry:Geometry},TimeValue>("time.selected-positional-geometry",{kind:kinds,geometry:geometryDomain});
const governor=boundedPort<TF,SourceOf>("time.position-governor",{kind:kinds});
const single={original:lexConst(true)},identity=(_row:unknown,s:SourceOf)=>s;
type Annotation<K extends keyof TokenAnnotations>=NonNullable<TokenAnnotations[K]>;
const clockSource=originalTimeWord<TF&{hour:number},TimeValue,Annotation<"clockValue">>("time.original-clock",{kind:kinds,hour:oneOf(...civilHours)},tokenReading("clockValue"),{kind:lexConst("clock"),hour:lexRead("row","hour")},
 (v,s)=>originalClockValue(s,v.value));
const weekdaySource=originalTimeWord<TF&{single:boolean},TimeValue,Annotation<"dayOfWeek">>("time.original-weekday",{kind:kinds,single:oneOf(false,true)},
 tokenReading("dayOfWeek"),{kind:lexConst("weekday"),single:lexCase(lexRead("row","length"),[[1,lexConst(true)]],lexConst(false))},(v,s)=>time(s,{dayOfWeek:v},v.length===1?{normalized:v[0],relation:AdviceRelation.On}:undefined));
const cadenceSource=originalTimeWord<TF&{glossCode:string|null},TimeValue,Annotation<"standingAbbreviation">>("time.original-abbreviation",{kind:kinds,...abbreviationFacet},
 tokenReading("standingAbbreviation"),{kind:lexRead("row","kind"),glossCode:abbreviationCode},({descriptor:d},s)=>time(s,{
 frequency:d.frequency,frequencyMax:d.frequencyMax,period:d.period,periodUnit:d.periodUnit,when:d.when,timingCode:d.code}));
const weekdayPrepositions=new Set([...getAdviceRelationSurfaceForms(AdviceRelation.In),...getAdviceRelationSurfaceForms(AdviceRelation.On)].filter(s=>{
 const r=resolveActionRelationSurface(s);return r===AdviceRelation.In||r===AdviceRelation.On;
}));
const positionPrepositions=new Set(CLOCK_LEAD_TOKENS);
for(const s of EVENT_PREPOSITIONS){const r=resolveActionRelationSurface(s);
 if(!EVERY_INTERVAL_TOKENS.has(s)&&r!==AdviceRelation.Before&&r!==AdviceRelation.After&&r!==AdviceRelation.With)positionPrepositions.add(s);}
const governorWords={clock:CLOCK_LEAD_TOKENS,event:positionPrepositions,weekday:weekdayPrepositions};
const governors=(["clock","event","weekday"] as const).map(kind=>originalTimeWord<TF,SourceOf,string>("time.governor."+kind,{kind:kinds},
 wordTable([...governorWords[kind]],s=>s),{kind:lexConst(kind)},identity));
const periodSource=originalTimeWord<Period&{civilDomain:boolean},TimeValue,Annotation<"periodWord">>("time.lexical-period",{kind:period,precision,civilDomain:flag},
 tokenReading("periodWord"),{kind:lexConst("period"),civilDomain:lexRead("row","civilDomain"),precision:lexRead("row","precision")},(v,s)=>({...time(s,interval(v.n,v.unit,v.high)),implicitCivilVisits:isCivilFrequencyUnit(v.unit)&&v.high===undefined&&!s.first.countedFrequency?true:undefined}));
const singularUnits=new Set(originalTimeLexicon.singularCourseUnitSpellings);
const units:{word:string;unit:FhirPeriodUnit;basis:UnitBasis;interval:boolean;implicitSingle:boolean}[]=[];
for(const word of INTERVAL_UNIT_TOKENS_DATA.keys()){const unit=mapIntervalUnit(word);if(unit)units.push({word,unit,interval:true,implicitSingle:singularUnits.has(word),basis:unit===FhirPeriodUnit.Day||unit===FhirPeriodUnit.Week?"fixed-civil":unit===FhirPeriodUnit.Month||unit===FhirPeriodUnit.Year?"calendar":"elapsed"});}
for(const [word,unit] of INSTRUCTION_DURATION_UNITS)if(unit===FhirPeriodUnit.Second)units.push({word,unit,interval:false,implicitSingle:false,basis:"elapsed"});
const unitSource=originalTimeWord<Single&{basis:UnitBasis;interval:boolean;implicitSingle:boolean;civilDay:boolean},PeriodValue,typeof units[number]>("time.unit-nominal",{original:yes,basis:unitBasis,interval:flag,implicitSingle:flag,civilDay:flag},wordTable(units,r=>r.word),
 {...single,civilDay:lexCase(lexRead("row","unit"),[[FhirPeriodUnit.Day,lexConst(true)]],lexConst(false)),basis:lexRead("row","basis"),interval:lexRead("row","interval"),implicitSingle:lexRead("row","implicitSingle")},(r,source)=>({unit:r.unit,source}));
const everySource=originalTimeWord<Single,SourceOf,string>("time.period-governor",{original:yes},wordTable([...EVERY_INTERVAL_TOKENS],s=>s),single,identity);
// A denominator determiner ("a day", "per hour") needs its own
// frequency numerator. It is not an independent recurring time.
const denominatorSource=originalTimeWord<Single,SourceOf,string>("time.original-frequency-denominator",{original:yes},
 wordTable([...FREQUENCY_CONNECTOR_WORDS].filter(w=>!EVERY_INTERVAL_TOKENS.has(w)),s=>s),single,identity);
const classifiedPeriod=boundedPort<{},TimeValue>("time.frequency-denominator",{});
// Once a period selects a classified count, neither the presence of its noun
// nor point-vs-range can license a different recipient. Keep only its proof.
const frequencyNumerator=boundedPort<{},NumberValue>("time.frequency-numerator",{});
const classifiers=[...FREQUENCY_TIMES_WORDS].map(word=>({word,countNoun:word==="time"||word==="times"}));
const timesSource=originalTimeWord<{countNoun:boolean},SourceOf,typeof classifiers[number]>("time.frequency-classifier",{countNoun:flag},
 wordTable(classifiers,s=>s.word),{countNoun:lexRead("row","countNoun")},identity);
const countWords=objectEntries(FREQUENCY_SIMPLE_WORDS).filter(x=>x[1]>0).map(([word,n])=>({word,n,single:n===1}));
// An actually exclusive lexical phrase is the original single-treatment
// operator even if a locale gives its physical token the gloss "once".
const exclusiveWords=[...new Set(singlePhrases.filter(r=>r.length===1).map(r=>r[0]))];
const exactSource={port:boundedPort<{single:boolean},NumberValue>("time.simple-frequency",{single:flag},
 declaredLexical(wordTable(countWords,r=>r.word),{single:lexRead("row","single")},
 {realize:({match,source})=>({n:match.row.n,source:source as SourceOf})},{source:"occurrence",
 where:lexCase(lexRead("first","lower"),exclusiveWords.map(w=>[w,lexConst(false)] as const),lexConst(true))}))};
const sources=[clockSource,cadenceSource,weekdaySource,...governors,periodSource,unitSource,everySource,denominatorSource,timesSource,exactSource];
const barePeriod=periodSource.port,unit=boundedPort<Single&{basis:UnitBasis},PeriodValue>("time.interval-unit",{original:yes,basis:unitBasis}),
 every=everySource.port,times=timesSource.port,exactCount=exactSource.port;
import {measuredDuration,originalDuration,originalTimeMeasure,occurrenceMeasure} from "./period-port";
export {measuredDuration} from "./period-port";
export const periodPort=boundedPort<Period,TimeValue>("time.period-only",{kind:period,precision});
export const certifiedTimePort=boundedPort<TF,TimeValue>("time.standing-expression",{kind:kinds});
export type TimedFrontier=MeasuredFrontier;
export const timedMeasuredMemberPort=boundedPort<TimedFrontier,CompositionMember>("time.measured-holder",{...selectedAddressLayout,
 singularImmediate:flag,kind:oneOf("measured"),qualified:flag,timeAuthority,before:flag,after:flag,negative:negativeLicense});
function time(source:SourceOf,s:HpsgScheduleFeature,argument?:Pick<import("../../../types").AdviceArgument,"normalized"|"relation">):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};return {lexicalSource:source,range,slots:timeSlots(s),schedule,origins:[source.first,source.last],
  daughters:[{value:schedule,sourceRange:range,argument:{role:Role.Time,...argument,span:range,text:source.text}}]};
}
/** Publish an already selected original Clock as an ordinary Time constituent. */
export function originalClockValue(source:SourceOf,clock:string):TimeValue{return time(source,{timeOfDay:[clock]},{normalized:clock});}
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
 const scope=endpoint(t,c.source,prefix),schedule={...scope.schedule,frequency:c.n,frequencyMax:c.high,timingCode:undefined,sourceRanges:[scope.range]};
 // The selected numerator and denominator, not a spelling lookup on their
 // concatenation, establish any complete standard count (e.g. twice a day).
 return {...scope,implicitCivilVisits:undefined,schedule,daughters:scope.daughters?.map(d=>{
  const argument=cadenceTimeArgument(schedule,d.sourceRange,d.argument.text),labels=argument.coding?.code&&cadenceArgumentLabels(argument.coding.code);
  return {...d,value:schedule,argument:labels?{...argument,i18n:labels}:argument};
 })};
}
const simplePositions=boundedPort<TF,TimeValue>("time.original-local-expression",{kind:kinds});
export const certifiedAbsoluteDates=localizedFamily(()=>absoluteDateGrammar(simplePositions),{byLocale:true,catalogKeys:[],using:o=>absoluteDateGrammar(simplePositions,o)});
const bounds=courseBoundFamily(certifiedTimePort,unit,measuredDuration,unitSource.port);
export const certifiedTreatmentCycles=treatmentCycleFamily(courseBoundOperator,measuredDuration,periodPort,certifiedTimePort);
export const certifiedWeeklyGrammar=weeklyFamily(certifiedTimePort,position,weekdaySource.port,unit,every,periodPort,governors[2].port);
export const certifiedMonthlyGrammar=monthlyFamily(certifiedTimePort,weekdaySource.port,every,governors[2].port,unit);
const lists=registeredTimeLists(simplePositions,weekdaySource.port,governors[2].port,endpoint);
export const certifiedTimeLists:GrammarFamily={lexicalPorts:[],phraseRules:lists};
export const certifiedCalendarExceptions:GrammarFamily={lexicalPorts:[calendarExceptionHead],phraseRules:[
  deriveUnary({id:"calendar.lexical-universal-day",input:barePeriod,out:universalCivilDay,requires:[is(slot(barePeriod,"civilDomain"),true)],assign:{},selectedInputs:"left",realize:(_f,d)=>d.value}),
  deriveBinary({id:"calendar.quantified-universal-day",left:every,right:unitSource.port,out:universalCivilDay,rightRequires:[is(slot(unitSource.port,"civilDay"),true),is(slot(unitSource.port,"implicitSingle"),true)],assign:{},selectedInputs:"both",realize:(_f,q,u)=>time(combined(q.value,u.value.source),interval(1,u.value.unit))}),
  ...calendarExclusion(certifiedTimePort),
  ...(["weekday","date-event"] as const).map(kind=>deriveUnary({id:"calendar.restrictable/"+kind,input:certifiedTimePort,out:calendarOperands,requires:[is(slot(certifiedTimePort,"kind"),kind)],assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,d)=>d.value})),
]};
const hourOperand=originalTimeWord<TF&{hour:number},TimeValue,Annotation<"wholeHourOperand">>("time.unit-licensed-hour",{kind:kinds,hour:oneOf(...civilHours)},tokenReading("wholeHourOperand"),{kind:lexConst("clock"),hour:lexRead("row","hour")},(v,s)=>originalClockValue(s,v.value));
const successive=successiveCivilDayRules(unitSource.port);
const clockRanges=civilWindowGrammar(governors[0].port,hourOperand.port);
const temporalBase:GrammarFamily={
 lexicalPorts:[...successive.lexicalPorts,hourOperand.port,...clockRanges.lexicalPorts,...complementSources,originalMeridiemClock,adjustmentHead,inElapsedGovernor,...eventBoundGovernors,originalWindow,...bounds.lexicalPorts,...sources.map(s=>s.port)],
 phraseRules:[...successive.phraseRules,...clockRanges.phraseRules,...otherDayNounRules(unitSource.port,governors[2].port),...contrastRules,...daypartClockRules(located),...measuredClockRules(position),...orderOriginRules(certifiedTimePort),...eventOccurrenceRules(simplePositions),...eventBoundRules(certifiedTimePort,governors[1].port),...eventWindowRules(certifiedTimePort),...elapsedPointRules(measuredDuration),...dependentRepeatRules,...positivePhaseRules,...adjustmentRules,...bounds.phraseRules,...openActionTimeRules,...temporalIntersection(certifiedTimePort),publishMeasuredMember(timedMeasuredMemberPort,fromLeft("qualified"),undefined,fromLeft("singularImmediate")),
  deriveUnary({id:"time.ordinary-position",input:simplePositions,out:certifiedTimePort,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  ...([true,false] as const).map(named=>deriveUnary({id:named?"time.intrinsic-event":"time.intrinsic-unspecified-meal",input:bareEvent,out:position,
   requires:[is(slot(bareEvent,"immediate"),false),named?is(slot(bareEvent,"meal"),"none"):isOneOf(slot(bareEvent,"meal"),"before","after","with")],
   assign:{kind:literal(named?"event":"unindexed-event"),governor:literal("event"),geometry:fromLeft("domain")},selectedInputs:"left",realize:(_f,t)=>t.value})),
  deriveUnary({id:"time.intrinsic-immediate",input:bareEvent,out:position,requires:[is(slot(bareEvent,"immediate"),true)],assign:{kind:literal("immediate"),governor:literal("immediate"),geometry:literal(null)},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.event-local-offset",input:governedEvent,out:simplePositions,requires:[is(slot(governedEvent,"displaced"),true)],assign:{kind:literal("displaced-event")},selectedInputs:"left",realize:(_f,e)=>e.value}),
  ...([true,false] as const).map(named=>deriveUnary({id:named?"time.related-event":"time.related-unspecified-meal",input:governedEvent,out:simplePositions,
   requires:[is(slot(governedEvent,"displaced"),false),named?is(slot(governedEvent,"meal"),"none"):isOneOf(slot(governedEvent,"meal"),"before","after","with")],
   assign:{kind:literal(named?"event":"unindexed-event")},selectedInputs:"left",realize:(_f,t)=>t.value})),
  deriveUnary({id:"time.position/"+clockSource.port.id,input:clockSource.port,out:civilClock,assign:{hour:fromLeft("hour")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.position/"+cadenceSource.port.id,input:cadenceSource.port,out:position,assign:{kind:fromLeft("kind"),governor:fromLeft("kind"),geometry:literal(null)},selectedInputs:"left",realize:(_f,t)=>t.value}),
  ...governors.map(s=>deriveUnary({id:"time.governor/"+s.port.id,input:s.port,out:governor,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,t)=>t.value})),
  deriveUnary({id:"time.clock-meridiem",input:originalMeridiemClock,out:civilClock,assign:{hour:fromLeft("hour")},
   selectedInputs:"left",realize:(_f,m)=>originalClockValue(m.value,parseClockToken(m.value.first,m.value.last)!.value)}),
  deriveUnary({id:"clock.point-position",input:civilClock,out:position,assign:{kind:literal("clock"),governor:literal("clock"),geometry:fromLeft("hour")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveUnary({id:"time.selected-bare-position",input:position,out:located,assign:{kind:fromLeft("kind"),geometry:fromLeft("geometry")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.position-selection",left:governor,right:position,out:located,
   unify:[agree(slot(governor,"kind"),slot(position,"governor"))],assign:{kind:fromRight("kind"),geometry:fromRight("geometry")},selectedInputs:"both",realize:(_f,l,r)=>endpoint(r.value,l.value,true)}),
  deriveUnary({id:"time.closed-positional-reading",input:located,out:simplePositions,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"clock.complete-qualified-point",input:refinedCivilClock,out:simplePositions,requires:[is(slot(refinedCivilClock,"relativeDay"),false)],assign:{kind:literal("clock")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.standing-period",input:barePeriod,out:periodPort,assign:{kind:fromLeft("kind"),precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.interval-unit-selection",input:unitSource.port,out:unit,requires:[is(slot(unitSource.port,"interval"),true)],assign:{original:literal(true),basis:fromLeft("basis")},selectedInputs:"left",realize:(_f,u)=>u.value}),
  deriveUnary({id:"time.interval-quantity-selection",input:originalDuration,out:measuredDuration,requires:[is(slot(originalDuration,"interval"),true)],assign:{precision:fromLeft("precision"),basis:fromLeft("basis"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,u)=>u.value}),
  deriveBinary({id:"time.number-and-unit",left:magnitude,right:unitSource.port,out:originalTimeMeasure,leftRequires:[is(slot(magnitude,"upperPositive"),true)],
   assign:{precision:fromLeft("precision"),basis:fromRight("basis"),integral:fromLeft("integral"),interval:fromRight("interval"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower")},
   selectedInputs:"both",realize:(_f,n,u)=>{const value=n.value.value??n.value.range!.low,high=n.value.range?.high,unit=u.value.unit,source=combined(n.value.source,u.value.source);
     return {...time(source,{}),magnitude:{value,high,unit,source}};}}),
  deriveUnary({id:"time.interval-quantity",input:originalTimeMeasure,out:originalDuration,requires:[is(slot(originalTimeMeasure,"positive"),true)],
   assign:{precision:fromLeft("precision"),basis:fromLeft("basis"),integral:fromLeft("integral"),interval:fromLeft("interval")},
   selectedInputs:"left",realize:(_f,t)=>{const m=t.value.magnitude!;return {...time(m.source,interval(m.value,m.unit,m.high)),implicitCivilVisits:isCivilFrequencyUnit(m.unit)&&m.high===undefined?true:undefined,magnitude:m};}}),
  deriveUnary({id:"time.positive-occurrence-measure",input:measuredDuration,out:occurrenceMeasure,assign:{basis:fromLeft("basis")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"time.zero-bounded-occurrence-measure",input:originalTimeMeasure,out:occurrenceMeasure,
   requires:[is(slot(originalTimeMeasure,"precision"),"range"),is(slot(originalTimeMeasure,"zeroLower"),true),is(slot(originalTimeMeasure,"basis"),"elapsed")],
   assign:{basis:fromLeft("basis")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.period-of-measure",left:every,right:measuredDuration,out:periodPort,assign:{kind:literal("period"),precision:fromRight("precision")},
   selectedInputs:"both",realize:(_f,g,u)=>endpoint(u.value,g.value,true)}),
  deriveUnary({id:"time.absolute-period",input:periodPort,out:certifiedTimePort,assign:{kind:literal("cadence")},selectedInputs:"left",realize:(_f,t)=>measuredIntervalTime(t.value)}),
  ...unmarkedOccurrenceWord(exactCount,singleVisit),
  deriveUnary({id:"time.single-word-frequency",input:exactCount,out:count,assign:{precision:literal("point"),countNoun:literal(false)},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.classified-frequency",left:magnitude,right:times,out:count,leftRequires:[is(slot(magnitude,"integral"),"yes"),is(slot(magnitude,"upperPositive"),true)],
   assign:{precision:fromLeft("precision"),countNoun:fromRight("countNoun")},selectedInputs:"both",
   realize:(_f,n,t)=>({n:n.value.value??n.value.range!.low,high:n.value.range?.high,source:combined(n.value.source,t.value)})}),
  deriveUnary({id:"time.count-as-frequency",input:count,out:frequencyNumerator,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"time.cadence-denominator",input:periodPort,out:classifiedPeriod,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"time.determined-denominator",left:denominatorSource.port,right:unit,out:classifiedPeriod,assign:{},selectedInputs:"both",
   realize:(_f,g,u)=>time(combined(g.value,u.value.source),interval(1,u.value.unit))}),
  deriveBinary({id:"time.frequency-per-period",left:frequencyNumerator,right:classifiedPeriod,out:certifiedTimePort,assign:{kind:literal("cadence")},
   selectedInputs:"both",realize:(_f,n,t)=>frequency(n.value,t.value,true)}),
  deriveBinary({id:"time.period-with-frequency",left:periodPort,right:frequencyNumerator,out:certifiedTimePort,assign:{kind:literal("cadence")},
   selectedInputs:"both",realize:(_f,t,n)=>frequency(n.value,t.value,false)}),
  ...externalPrescriptionTime(timedMeasuredMemberPort)
 ]};

/** A registered suffixed civil clock uses the same selected original hour
 * and full provider unit; a quantity by itself cannot supply a Clock.
 * The complete unit may include punctuation in the provider vocabulary. */

function temporalVocabulary(rows:readonly (readonly string[])[]=[],options?:ParseOptions):GrammarFamily {
 const extent=packedCourseGovernors(options?.locale?getMedicationLexerLocalePack(options.locale)?.relativeCourseGovernors:undefined);
 const events=eventGrammar(options),immediate=eventImmediacy(options),references=originalAdministrationReference(options),outcomes=courseOutcomeFamily(certifiedTimePort,options);
 // A definite anaphoric position has a real original bearer but no clock
 // yet. It is NOT a member of a clock list or an inferred daily frequency.
 const forms=TIMING_ANAPHORA_PHRASES.map(words=>[...words]);
 for(const {surface,definition} of originalInstructionConceptForms(options))if(definition.role===Role.Time&&previousTimeConcept(definition.code)){
  const words=lexVocabulary(surface,options).map(x=>x.lower);
  if(words.length)forms.push(words);
 }
 const source=originalTimeWord<{},TimeValue,readonly string[]>("time.original-recurrence-reference",{},
   lexicalVocabulary<readonly string[],Token>(forms,w=>w,tokenText<Token>("lower")),{},(_w,s)=>time(s,{timingReference:"previous",unresolvedClock:s.range}));
 const continues=originalTimeWord<{},SourceOf,string>("time.original-forward-continuation",{},wordTable(originalTimeLexicon.openEndedContinuationTokens,s=>s),{},identity);
 const asPosition=deriveUnary({id:"time.open-referenced-position",input:source.port,out:definitePositionReference,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value});
 const continuation=deriveBinary({id:"time.continuing-referenced-position",left:source.port,right:continues.port,out:definitePositionReference,assign:{},
  selectedInputs:"both",realize:(_f,t,m)=>{const s=combined(t.value.lexicalSource!,m.value);return time(s,{timingReference:"previous",unresolvedClock:s.range});}});
 const ordinary=deriveUnary({id:"time.definite-position-role",input:definitePositionReference,out:standingTime,assign:roleEquations(k=>literal(k==="position")),selectedInputs:"left",realize:(_f,t)=>t.value});
 const gloss=corroboratedCadence(cadenceSource.port,certifiedTimePort,"cadence",options),base={lexicalPorts:[...extent.lexicalPorts,...temporalBase.lexicalPorts,...events.lexicalPorts,...immediate.lexicalPorts,...outcomes.lexicalPorts,...gloss.lexicalPorts,...references.lexicalPorts,source.port,continues.port],phraseRules:[...extent.phraseRules,...temporalBase.phraseRules,...events.phraseRules,...immediate.phraseRules,...outcomes.phraseRules,...gloss.phraseRules,...unresolvedPhaseReview(gloss.reviewLead),...references.phraseRules,asPosition,continuation,ordinary]};
 if(!rows.length)return base;
 // A period can finish an abbreviation AND end a clause. Keep the
 // complete registered unit, and its nucleus only with that very same
 // following physical period. No new undotted spelling or split rule.
 type Suffix={parts:readonly string[];periodAt:number};
 const readings:Suffix[]=[],widths=new Set<number>();
 for(const parts of rows){readings.push({parts,periodAt:0});if(parts.length>1&&parts[parts.length-1]==="."){
  const n=parts.length-1;readings.push({parts:parts.slice(0,n),periodAt:n});widths.add(n);}}
 const table=lexicalVocabulary<Suffix,Token>(readings,r=>r.parts,tokenText<Token>("lower"));
 const originalPeriod=lexCase(lexRead("row","periodAt"),Array.from(widths,n=>[n,lexWindow(wordWindow(["original"],"",[[{offset:n,words:["."]}]]))]as const),lexConst(true));
 const suffix={port:boundedPort<Single,SourceOf>("time.selected-clock-unit",{original:yes},declaredLexical(table,single,lexRead("source"),{source:"occurrence",where:originalPeriod}))};
 return {lexicalPorts:[...base.lexicalPorts,suffix.port],phraseRules:[...base.phraseRules,
  ...[hourOperand.port,clockSource.port].map(p=>deriveBinary({id:"time.licensed-unit-clock/"+p.id,left:p,right:suffix.port,out:civilClock,
   assign:{hour:fromLeft("hour")},selectedInputs:"both",realize:(_f,h,u)=>originalClockValue(combined(h.value.lexicalSource!,u.value),h.value.schedule.timeOfDay![0])}))]};
}
export const certifiedTemporalGrammar:GrammarFamily=localizedFamily(temporalVocabulary,{byLocale:true,catalogKeys:["instructionConceptMap","symptomMap","prnReasonMap"],
 using:opts=>temporalVocabulary(getMedicationLexerLocalePack(opts.locale!)?.clockSuffixSequences,opts)});
