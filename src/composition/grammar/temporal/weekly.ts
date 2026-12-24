import {localizedFamily} from "../../family";
import {boundedPort,deriveUnary,deriveBinary,literal,oneOf,slot,lexRead,fromLeft,fromRight,lexCase,lexConst,lexicalVocabulary,tokenText} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Source} from "../action/terms";
import {rangeConnector} from "../quantity/interval";
import {originalTimeWord} from "./word-ports";
import {bareEvent,governedEvent} from "./events";
import {periodMultiplier,civilPeriodMultiplier} from "./period-multiplier";
import {timeSlots,measuredIntervalTime,type TimeValue} from "./values";
import {selectedUnion,positionalTime,roleEquations,type TimingAtom} from "./intersection";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {AdviceArgumentRole,FhirPeriodUnit} from "../../../types";
import type {Token} from "../../../parser-state";
import {getMedicationLexerLocalePack,type PeriodMultiplierTerm} from "../../../lexer/locale";
import {expandDayMeaningRange} from "../../../lexer/meaning";
import {buildPeriodScheduleFeature} from "../../../hpsg/timing-lexicon";
import type {UnitBasis} from "./treatment-cycle";
type Orig={readonly original:true};
const cyclicEvent=boundedPort<{unitStep:boolean},TimeValue>("time.civil-event-recurrence",{unitStep:oneOf(true,false)});
const part=boundedPort<{},TimeValue>("calendar.week-range-open",{}),days=boundedPort<{named:boolean},TimeValue>("calendar.week-members",{named:oneOf(true,false)});
function through(a:Source,b:Source):Source{
 const input=a.input,range={start:a.range.start,end:b.range.end};
 return {input,range,first:a.first,last:b.last,provider:a.provider,get text(){return input.slice(range.start,range.end);}};
}
function selected(source:Source,s:HpsgScheduleFeature):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};
 return {lexicalSource:source,range,slots:timeSlots(s),schedule,origins:[source.first,source.last],
   daughters:[{sourceRange:range,value:schedule,argument:{role:AdviceArgumentRole.Time,span:range,text:source.text}}]};
}
/** A governed cadence carries the original distance and the original rule's
 * schedule independently. An implicit single visit is not a claimed count. */
function cyclicDistance(n:{n:number;source:Source},unit:FhirPeriodUnit,schedule:HpsgScheduleFeature,source=n.source):TimeValue{
 return {...selected(source,schedule),magnitude:{value:n.n,unit,source}};
}
/** Only the original week multiplier governs these named positions. Each
 * independently selected disjunction arm keeps its own cardinality. */
export function weeklyPositions(n:{n:number;source:Source},d:TimeValue):TimeValue{
 const cadence=buildPeriodScheduleFeature(n.n,FhirPeriodUnit.Week);
 return {...selectedUnion(measuredIntervalTime(cyclicDistance(n,FhirPeriodUnit.Week,cadence)),d),calendarBasis:{cadence,obligatoryDays:d.schedule.dayOfWeek!.length}};
}
/** A named daily habit has one occurrence for each selected position in a
 * jointly authored arm. A bare daypart does not by itself assert a period. */
export function dailyPositions(n:{n:number;source:Source},d:TimeValue):TimeValue{
 const cadence={period:n.n,periodUnit:FhirPeriodUnit.Day};
 return {...selectedUnion(measuredIntervalTime(cyclicDistance(n,FhirPeriodUnit.Day,cadence)),d),lexicalSource:d.lexicalSource&&through(n.source,d.lexicalSource)};
}
/** Weekdays are cyclic positions, not quantities. A selected range of
 * weekdays spills across the week boundary, never into the dose or a civil
 * date. An original multiplier can select any temporal unit, including
 * the recurrence week of a selected weekday set. */
export function weeklyFamily(out:Port<{readonly kind:TimingAtom},TimeValue>,position:Port<{readonly kind:TimingAtom;readonly governor:TimingAtom},TimeValue>,
 weekday:Port<{readonly kind:TimingAtom;single:boolean},TimeValue>,unit:Port<Orig&{basis:UnitBasis},{readonly unit:FhirPeriodUnit;readonly source:Source}>,
 every:Port<Orig,Source>,period:Port<{readonly kind:"period";readonly precision:"point"|"range"},TimeValue>,calendarGovernor:Port<{readonly kind:TimingAtom},Source>):GrammarFamily{
 const configure=(entries:readonly PeriodMultiplierTerm[]=[]):GrammarFamily=>{
  const table=lexicalVocabulary<PeriodMultiplierTerm,Token>(entries.filter(r=>!r.position&&Number.isSafeInteger(r.multiplier)&&r.multiplier>0),r=>r.words,tokenText<Token>("lower"));
  const terms=originalTimeWord<{scope:PeriodMultiplierTerm["scope"];unitStep:boolean},{n:number;source:Source},PeriodMultiplierTerm>("time.registered-period-operator",
    {scope:oneOf("governed","standalone"),unitStep:oneOf(false,true)},table,{scope:lexRead("row","scope"),unitStep:lexCase(lexRead("row","multiplier"),[[1,lexConst(true)]],lexConst(false))},(r,source)=>({n:r.multiplier,source})).port;
  const fixed=entries.filter((r):r is PeriodMultiplierTerm&{position:NonNullable<PeriodMultiplierTerm["position"]>}=>!!r.position&&Number.isSafeInteger(r.multiplier)&&r.multiplier>0);
  const fixedTable=lexicalVocabulary<typeof fixed[number],Token>(fixed,r=>r.words,tokenText<Token>("canonical","lower"));
  const idiom=originalTimeWord<{},TimeValue,typeof fixed[number]>("time.original-cyclic-position",{},fixedTable,{},(r,source)=>
   selected(source,buildPeriodScheduleFeature(r.multiplier,r.position.unit,r.position.when))).port;
  return {lexicalPorts:[terms,idiom],phraseRules:[
   deriveUnary({id:"time.cyclic-position",input:idiom,out,assign:{kind:literal("anchored-cadence")},selectedInputs:"left",realize:(_f,t)=>t.value}),
   deriveUnary({id:"time.unmarked-period-distance",input:every,out:periodMultiplier,assign:{unitStep:literal(true)},selectedInputs:"left",realize:(_f,s)=>({n:1,source:s.value})}),
   deriveUnary({id:"time.lexical-period-distance",input:terms,out:periodMultiplier,requires:[is(slot(terms,"scope"),"standalone")],assign:{unitStep:fromLeft("unitStep")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"time.governed-period-distance",left:every,right:terms,out:periodMultiplier,rightRequires:[is(slot(terms,"scope"),"governed")],
    assign:{unitStep:fromRight("unitStep")},selectedInputs:"both",realize:(_f,h,n)=>({n:n.value.n,source:through(h.value,n.value.source)})}),
   deriveUnary({id:"time.bare-calendar-locator",input:periodMultiplier,out:civilPeriodMultiplier,assign:{unitStep:fromLeft("unitStep")},
    selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"time.located-calendar-quantifier",left:calendarGovernor,right:periodMultiplier,out:civilPeriodMultiplier,
    assign:{unitStep:fromRight("unitStep")},selectedInputs:"both",realize:(_f,p,n)=>({n:n.value.n,source:through(p.value,n.value.source)})}),
   // Both units consume the same interval relation. Only a civil quantity
   // admits the original calendar governor; elapsed units retain their ordinary recurrence.
   ...[false,true].map(civil=>deriveBinary({id:civil?"time.multiplied-civil-unit":"time.multiplied-period-unit",left:civil?civilPeriodMultiplier:periodMultiplier,right:unit,out:period,
    rightRequires:[civil?isOneOf(slot(unit,"basis"),"fixed-civil","calendar"):is(slot(unit,"basis"),"elapsed")],
    assign:{kind:literal("period"),precision:literal("point")},selectedInputs:"both",realize:(_f,n,u)=>({...cyclicDistance(n.value,u.value.unit,buildPeriodScheduleFeature(n.value.n,u.value.unit),through(n.value.source,u.value.source)),implicitCivilVisits:u.value.unit===FhirPeriodUnit.Day?true:undefined})})),
   // A named daily position licenses the civil unit, not an arbitrary
   // elapsed duration. Generic meal, IMD and external Activity do not.
   ...[bareEvent,governedEvent].map(p=>deriveBinary({id:"time.civil-event-period/"+p.id,left:civilPeriodMultiplier,right:p,out:cyclicEvent,
    rightRequires:[is(slot(p,"meal"),"none"),...(p===bareEvent?[is(slot(bareEvent,"immediate"),false)]:[])],assign:{unitStep:fromLeft("unitStep")},selectedInputs:"both",
    realize:(_f,n,e)=>dailyPositions(n.value,e.value)})),
   deriveUnary({id:"time.complete-civil-event",input:cyclicEvent,out,assign:{kind:literal("anchored-cadence")},selectedInputs:"left",realize:(_f,t)=>t.value}),
   // Coindexed unit-day determiners may be repeated on separate operands.
   // A non-unit step cannot silently unify with a different marked cadence.
   deriveUnary({id:"time.distributed-civil-event",input:cyclicEvent,out:positionalTime,requires:[is(slot(cyclicEvent,"unitStep"),true)],
    assign:{...roleEquations(k=>literal(k==="cadence"||k==="position")),kind:literal("event"),daySelection:literal("eligible")},selectedInputs:"left",realize:(_f,t)=>t.value}),
   deriveUnary({id:"calendar.original-week-members",input:weekday,out:days,assign:{named:fromLeft("single")},selectedInputs:"left",realize:(_f,d)=>d.value}),
   deriveBinary({id:"calendar.week-range-start",left:weekday,right:rangeConnector,out:part,
    leftRequires:[is(slot(weekday,"single"),true)],rightRequires:[is(slot(rangeConnector,"role"),"plain")],assign:{},selectedInputs:"left",realize:(_f,d)=>d.value}),
   deriveBinary({id:"calendar.week-range-end",left:part,right:weekday,out:days,rightRequires:[is(slot(weekday,"single"),true)],
    assign:{named:literal(true)},selectedInputs:"both",realize:(_f,a,b)=>selected(through(a.value.lexicalSource!,b.value.lexicalSource!),
      {dayOfWeek:expandDayMeaningRange(a.value.schedule.dayOfWeek![0],b.value.schedule.dayOfWeek![0])})}),
   deriveUnary({id:"calendar.week-positions",input:days,out:position,assign:{kind:literal("weekday"),governor:literal("weekday")},selectedInputs:"left",realize:(_f,d)=>d.value}),
   ...[true,false].map(named=>deriveBinary({id:"time.civil-week-recurrence/"+(named?"named":"group"),left:civilPeriodMultiplier,right:days,out,
    rightRequires:[is(slot(days,"named"),named)],leftRequires:named?undefined:[is(slot(civilPeriodMultiplier,"unitStep"),true)],assign:{kind:literal("periodic-calendar")},
    selectedInputs:"both",realize:(_f,n,d)=>weeklyPositions(n.value,d.value)}))
  ]};
 };
 return localizedFamily(()=>configure(),{byLocale:true,catalogKeys:[],using:o=>configure(getMedicationLexerLocalePack(o.locale!)?.periodMultipliers)});
}
