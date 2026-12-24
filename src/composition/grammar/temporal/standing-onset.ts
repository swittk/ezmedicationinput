import {oneOf,boundedPort,lexRead,lexConst,lexCase,declaredLexical} from "../../bounded";
import {normalizePeriodRange} from "../../../timing-period";
import {civilHours} from "./clock-domain";
import {abbreviationCode,abbreviationFacet} from "./cadence-gloss";
import {originalTimeWord,tokenReading,wordTable} from "./word-ports";
import {CLOCK_LEAD_TOKENS,EVENT_PREPOSITIONS} from "../../../hpsg/lexical-classes";
import {buildPeriodScheduleFeature,EVERY_INTERVAL_TOKENS,FREQUENCY_SIMPLE_WORDS} from "../../../hpsg/timing-lexicon";
import {resolveActionRelationSurface,getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import type {TokenAnnotations} from "../../../lexer/meaning";
import {AdviceArgumentRole as Role,AdviceRelation,type FhirPeriodUnit} from "../../../types";
import {objectEntries} from "../../../utils/object";
import type {Source as SourceOf} from "../action/terms";
import type {OccurrenceCount as NumberValue} from "../quantity/occurrence-count";
import type {TimingAtom} from "./intersection";
import {timeSlots,isCivilFrequencyUnit,type TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {singlePhrases} from "./single-visit-phrases";
type TK=TimingAtom;
const kinds=oneOf("order-point","immediate","calendar-exception","clock","event","displaced-event","unindexed-event","weekday","periodic-calendar","calendar-member","cadence","anchored-cadence","course","count","limit","date-event","date-start","date-end"),yes=oneOf(true),period=oneOf("period");
interface TF{readonly kind:TK}
type Single={readonly original:true};
interface Period{readonly kind:"period"; readonly precision:"point"|"range"}
const precision=oneOf("point","range");
const single:{original:ReturnType<typeof lexConst>}={original:lexConst(true)},identity=(_row:unknown,s:SourceOf)=>s;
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
const periodSource=originalTimeWord<Period&{civilDomain:boolean},TimeValue,Annotation<"periodWord">>("time.lexical-period",{kind:period,precision,civilDomain:oneOf(false,true)},
 tokenReading("periodWord"),{kind:lexConst("period"),civilDomain:lexRead("row","civilDomain"),precision:lexRead("row","precision")},(v,s)=>({...time(s,interval(v.n,v.unit,v.high)),implicitCivilVisits:isCivilFrequencyUnit(v.unit)&&v.high===undefined&&!s.first.countedFrequency?true:undefined}));
const everySource=originalTimeWord<Single,SourceOf,string>("time.period-governor",{original:yes},wordTable([...EVERY_INTERVAL_TOKENS],s=>s),single,identity);
const countWords=objectEntries(FREQUENCY_SIMPLE_WORDS).filter(x=>x[1]>0).map(([word,n])=>({word,n,single:n===1}));
// An actually exclusive lexical phrase is the original single-treatment
// operator even if a locale gives its physical token the gloss "once".
const exclusiveWords=[...new Set(singlePhrases.filter(r=>r.length===1).map(r=>r[0]))];
const exactSource={port:boundedPort<{single:boolean},NumberValue>("time.simple-frequency",{single:oneOf(false,true)},
 declaredLexical(wordTable(countWords,r=>r.word),{single:lexRead("row","single")},
 {realize:({match,source})=>({n:match.row.n,source:source as SourceOf})},{source:"occurrence",
 where:lexCase(lexRead("first","lower"),exclusiveWords.map(w=>[w,lexConst(false)] as const),lexConst(true))}))};
function time(source:SourceOf,s:HpsgScheduleFeature,argument?:Pick<import("../../../types").AdviceArgument,"normalized"|"relation">):TimeValue{
 const range=source.range,schedule={...s,sourceRanges:[range]};return {lexicalSource:source,range,slots:timeSlots(s),schedule,origins:[source.first,source.last],
  daughters:[{value:schedule,sourceRange:range,argument:{role:Role.Time,...argument,span:range,text:source.text}}]};
}
/** Publish an already selected original Clock as an ordinary Time constituent. */
function originalClockValue(source:SourceOf,clock:string):TimeValue{return time(source,{timeOfDay:[clock]},{normalized:clock});}
function interval(n:number,unit:FhirPeriodUnit,high?:number):HpsgScheduleFeature {
 if(high===undefined)return buildPeriodScheduleFeature(n,unit);
 const r=normalizePeriodRange(n,high,unit);return {period:r.low,periodMax:r.high,periodUnit:r.unit,frequency:1};
}
export {kinds,yes,period,precision,type TF,type Single,type Period,single,identity,type Annotation,clockSource,cadenceSource,weekdaySource,governors,periodSource,everySource,exactSource,time,interval,originalClockValue};
export const originalTimingOnsets=[clockSource,cadenceSource,weekdaySource,...governors,periodSource,everySource,exactSource].map(s=>s.port);
