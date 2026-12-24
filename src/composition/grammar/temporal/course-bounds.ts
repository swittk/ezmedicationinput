import {originalDuration,durationLayout,originalCourseExtentHead as initialHead,type RelativeCourseExtent as RelativeExtent} from "./period-port";
import {forwardSlots} from "../action/slot-projection";
import {discharge} from "../action/discharge";
import {actionSlots,openActionSlots} from "../action/certified-ports";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {magnitude} from "../quantity/magnitude";
import {measuredQuotient} from "../quantity-division/period-total";
import {reviewOnlyLimits,reviewAdministrationMaximum} from "./unresolved-limit";
import {courseSpan,unitBasis,type UnitBasis,type DurationFacet,ordinaryCourseSpan} from "./treatment-cycle";
import {boundedPort,deriveUnary,deriveBinary,oneOf,literal,fromLeft,fromRight,slot,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Source} from "../action/terms";
import {bareMeasure,lexicalMeasuredHead} from "../action/certified-ports";
import {indicationOperator} from "../indication";
import {punctuationPort} from "../program/terminal";
import {COURSE_CONTINUATION_MODIFIERS,COURSE_INITIAL_MODIFIERS,EVENT_ARTICLE_TOKENS,COURSE_SPAN_LEAD_TOKENS,OCCURRENCE_COUNT_WORDS,SINGLE_OCCURRENCE_PHRASES,OCCURRENCE_CAP_PERIOD_PHRASES,FREQUENCY_ADVERB_UNITS_DATA,MAXIMUM_COUNT_LEAD_SEQUENCES,MAXIMUM_PERIOD_PREPOSITIONS,MAXIMUM_PERIOD_MODIFIERS,INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {COUNT_MARKER_TOKENS,mapFrequencyAdverb} from "../../../hpsg/timing-lexicon";
import vocab from "../../../hpsg/lexical-classes.json";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R,AdviceRelation,type AdviceArgument,type FhirPeriodUnit} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import type {TimingAtom} from "./intersection";
import {timeSlots,type TimeValue} from "./values";
import {originalTimeWord} from "./word-ports";
import {THAI_PHRASES} from "#stock/thai";

const statedDuration=boundedPort<DurationFacet&{interval:boolean},TimeValue>("time.governed-for-duration",{...durationLayout,interval:oneOf(false,true)});
type Mode="for"|"total"|"upper";
export type BoundSort="visits"|"amount";
type Sort=BoundSort;
export interface BoundQuantity {readonly n:number;readonly unit:string;readonly high?:number;readonly source:Source}
type Quantity=BoundQuantity;
interface Header {readonly mode:Mode;readonly words:readonly string[]}
const modes=oneOf("for","total","upper"),sorts=oneOf("visits","amount");
const words:Header[]=[];
for(const s of COURSE_SPAN_LEAD_TOKENS)words.push({mode:"for",words:[s]});
for(const s of COUNT_MARKER_TOKENS)if(!COURSE_SPAN_LEAD_TOKENS.has(s))words.push({mode:"total",words:[s]});
for(const s of vocab.occurrenceTotalHeads)words.push({mode:"total",words:[s]});
for(const s of MAXIMUM_COUNT_LEAD_SEQUENCES){words.push({mode:"upper",words:s});
 // The source lexer keeps a heading's terminal colon on the same word.
 words.push({mode:"upper",words:[...s.slice(0,-1),s[s.length-1]+":"]});}
// These are explicit single-treatment forms, not the open numerator in
// "once daily". Read the registered original phrase, including a reconstructed
// physical Thai lexeme whose spelling otherwise collapses to the numerator.
export const singlePhrases:readonly (readonly string[])[]=[...SINGLE_OCCURRENCE_PHRASES,
 ...THAI_PHRASES.filter(p=>p.canonical==="once").map(p=>[p.parts.join("")])];
export const singleVisit=originalTimeWord<Record<never,never>,Source,readonly string[]>("bound.single-treatment",{},
 lexicalVocabulary(singlePhrases,r=>r,tokenText<Token>("lower")),{},(_r,s)=>s).port;
// Original ordinal span qualifier: "first/initial" selects the leading
// extent of the same course. It is neither Day 1 of a recurring calendar
// nor a new stage. Only the actual For operator licenses implicit one unit.
const relativeForms:Array<{parts:string[];kind:RelativeExtent}>=[];
for(const [kind,modifiers] of [["initial",COURSE_INITIAL_MODIFIERS],["following",COURSE_CONTINUATION_MODIFIERS]] as const)
 for(const m of modifiers){relativeForms.push({kind,parts:[m]});for(const a of EVENT_ARTICLE_TOKENS)relativeForms.push({kind,parts:[a,m]});}
const initialModifier=originalTimeWord<{},Source&{kind:RelativeExtent},typeof relativeForms[number]>("bound.initial-modifier",{},
 lexicalVocabulary(relativeForms,r=>r.parts,tokenText<Token>("canonical","lower")),{},(r,s)=>({...s,kind:r.kind})).port;
/** A pack may express the complete prospective governor as a lexical unit.
 * Its temporal valence is exactly that of the compositional For+modifier. */
export function packedCourseGovernors(rows:readonly import("../../../lexer/locale").RelativeCourseGovernor[]=[]):GrammarFamily{
 if(!rows.length)return {lexicalPorts:[],phraseRules:[]};
 const src=originalTimeWord<{},Source&{kind:RelativeExtent},typeof rows[number]>("bound.original-relative-course-head",{},
  lexicalVocabulary(rows,r=>r.words,tokenText<Token>("lower")),{},(r,s)=>({...s,kind:r.kind})).port;
 return {lexicalPorts:[src],phraseRules:[deriveUnary({id:"bound.lexical-course-governor",input:src,out:initialHead,assign:{},selectedInputs:"left",realize:(_f,h)=>h.value})]};
}
function qualifiedExtent(kind:RelativeExtent,t:TimeValue):TimeValue{
 if(kind!=="following")return t;
 return {...t,daughters:t.daughters?.map(d=>({...d,courseOrigin:{kind:"duration" as const,relation:AdviceRelation.For,sourceRange:d.sourceRange,followsCourse:true as const}}))};
}
const followingTransition=boundedPort<{},undefined>("bound.following-real-transition",{});
const initialRightEdge=clinicalSourceRegion.withEnds(followingTransition,indicationOperator,punctuationPort,lexicalMeasuredHead).suffix;

const headSource=originalTimeWord<{mode:Mode},Source,Header>("bound.original-operator",{mode:modes},
 lexicalVocabulary<Header,Token>(words,r=>r.words,tokenText<Token>("canonical","lower")),{mode:lexRead("row","mode")},(_row,s)=>s).port;
// Formal scoped headings can name the same administration but do not by
// themselves classify an authored cardinal number as a count of visits.
const occurrenceTerms=[...OCCURRENCE_COUNT_WORDS].map(w=>({words:[w],count:true}));
for(const w of [...OCCURRENCE_COUNT_WORDS,...vocab.administrationScopeNouns]){
 if(!OCCURRENCE_COUNT_WORDS.has(w))occurrenceTerms.push({words:[w],count:false});
 occurrenceTerms.push({words:[w+":"],count:false},{words:[w,":"],count:false});
}
const nounSource=originalTimeWord<{count:boolean},Source,typeof occurrenceTerms[number]>("bound.original-visit-classifier",{count:oneOf(false,true)},
 lexicalVocabulary(occurrenceTerms,r=>r.words,tokenText<Token>("canonical","lower")),{count:lexRead("row","count")},(_r,s)=>s).port;
// A numerical window can follow IN; only a true denominator preposition
// governs an unquantified bare unit. Rolling windows need distinct scope.
const perWords=[...MAXIMUM_PERIOD_PREPOSITIONS].map(([word,x])=>({word,bare:!!x.unitDenominator,rolling:!!x.rolling}));
const bool=oneOf(false,true), windowHeadLayout={bare:bool,rolling:bool};
const perSource=originalTimeWord<{bare:boolean;rolling:boolean},Source,typeof perWords[number]>("bound.original-per",windowHeadLayout,
 lexicalVocabulary<typeof perWords[number],Token>(perWords,r=>[r.word],tokenText<Token>("lower")), {bare:lexRead("row","bare"),rolling:lexRead("row","rolling")},(_r,s)=>s).port;
const qualifiers=[...MAXIMUM_PERIOD_MODIFIERS].map(word=>({word,bare:INSTRUCTION_NOMINAL_ARTICLES.has(word)}));
const rollingTerm=originalTimeWord<{bare:boolean},Source,typeof qualifiers[number]>("bound.rolling-modifier",{bare:bool},
 lexicalVocabulary<typeof qualifiers[number],Token>(qualifiers,r=>[r.word],tokenText<Token>("lower")),{bare:lexRead("row","bare")},(_r,s)=>s).port;
const windowHead=boundedPort<{bare:boolean;rolling:boolean},Source>("bound.selected-window-governor",windowHeadLayout);
const dimensionedWindow=boundedPort<{basis:UnitBasis;rolling:boolean},BoundPeriod>("bound.dimensioned-window",{basis:unitBasis,rolling:bool});
const compactPeriods=new Map<string,{word:string;n:number;unit:FhirPeriodUnit}>();
for(const p of OCCURRENCE_CAP_PERIOD_PHRASES)if(p.parts.length===1)compactPeriods.set(p.parts[0],{word:p.parts[0],n:p.period,unit:p.periodUnit as FhirPeriodUnit});
for(const word of FREQUENCY_ADVERB_UNITS_DATA.keys()){const unit=mapFrequencyAdverb(word);if(unit)compactPeriods.set(word,{word,n:1,unit});}
const perWord=originalTimeWord<Record<never,never>,{n:number;unit:FhirPeriodUnit;source:Source},{word:string;n:number;unit:FhirPeriodUnit}>("bound.contracted-denominator",{},
 lexicalVocabulary([...compactPeriods.values()],r=>[r.word],tokenText<Token>("canonical","lower")),{},({n,unit},source)=>({n,unit,source})).port;
export const courseBoundOperator=boundedPort<{mode:Mode},Source>("bound.operator",{mode:modes});
const header=courseBoundOperator;
const range=oneOf("point","range");
const q=boundedPort<{sort:Sort;precision:"point"|"range"},Quantity>("bound.selected-quantity",{sort:sorts,precision:range});
export type SelectedBound={mode:Mode;sort:Sort;governor:Source;q:Quantity};
export const quantifiedCourseBound=boundedPort<{mode:Mode;sort:Sort;precision:"point"|"range"},SelectedBound>("bound.quantified",{mode:modes,sort:sorts,precision:range});
const bound=quantifiedCourseBound;
export type BoundPeriod={n:number;unit:FhirPeriodUnit;source:Source};
export const periodBound=boundedPort<{sort:Sort;precision:"point"|"range"},SelectedBound&{period:BoundPeriod;end:Source}>("bound.selected-ceiling-period",{sort:sorts,precision:range});
type Denominator={basis:"administration";source:Source}|{basis:"period";source:Source;period:BoundPeriod};
const scopeBasis=oneOf("administration","period");
const namedScope=boundedPort<{basis:Denominator["basis"]},Denominator>("bound.licensed-denominator",{basis:scopeBasis});
const scopedHeader=boundedPort<{basis:Denominator["basis"]},{governor:Source;scope:Denominator}>("bound.original-governor-with-period",{basis:scopeBasis});
const scopedMaximum=boundedPort<{basis:Denominator["basis"];sort:Sort;precision:"point"|"range"},SelectedBound&{scope:Denominator;end:Source}>("bound.scoped-maximum",{basis:scopeBasis,sort:sorts,precision:range});
/** A real maximum of medication administrations, reusable by either an
 * ordinary medication or a dependent Repeat. Never a mandatory count or
 * medicine quantity. The original bound and its witnesses are not re-read. */
export const occurrenceCeiling=boundedPort<{scope:"total"|"period"},TimeValue>("bound.selected-occurrence-ceiling",{scope:oneOf("total","period")});
const civilRolling=boundedPort<{},BoundPeriod>("bound.rolling-calendar-window",{});
import {originalDenominator as denominator} from "./period-port";
function through(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};
 return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
function receipt(h:Source,quant:Quantity,s:HpsgScheduleFeature,argument:Partial<AdviceArgument>,end=quant.source):TimeValue{
 const original=through(h,end),range=original.range,schedule={...s,sourceRanges:[range]};
 return {slots:timeSlots(s),schedule,range,origins:[h.first,quant.source.first,quant.source.last,end.last],
  daughters:[{value:schedule,sourceRange:range,argument:{role:R.Time,span:range,text:original.text,...argument}}]};
}
/** Both explicit and unmarked genuine course spans preserve the selected
 * time-unit quantity. A span, unlike a periodic interval, supplies no visits. */
export function courseLength(t:TimeValue,governor?:Source):TimeValue{
 return courseMagnitude(t.magnitude!,governor);
}
function courseMagnitude(m:NonNullable<TimeValue["magnitude"]>,governor?:Source):TimeValue{
 const n={n:m.value,high:m.high,unit:m.unit,source:m.source},first=governor??m.source;
 return {...receipt(first,n,{duration:n.n,durationMax:n.high,durationUnit:m.unit},{role:R.Duration,...(governor?{relation:AdviceRelation.For}:{}),
  quantity:n.high===undefined?{value:n.n,unit:n.unit}:{range:{low:n.n,high:n.high},unit:n.unit}}),lexicalSource:through(first,m.source)};
}
/** The operator selects a dimension, not an Action. A whole-course magnitude,
 * a count of visits, and an amount of medicine have different valence. Only
 * the first two can be whole-course bounds; a dose ceiling requires its
 * own original denominator. All number/Unit/order evidence is deferred. */
export function courseBoundFamily(out:Port<{readonly kind:TimingAtom},TimeValue>,
 unit:Port<{readonly original:true;basis:UnitBasis},{readonly unit:FhirPeriodUnit;readonly source:Source}>,
 duration:Port<DurationFacet,TimeValue>,
 originalUnit:Port<{original:true;basis:UnitBasis;interval:boolean;implicitSingle:boolean;civilDay:boolean},{unit:FhirPeriodUnit;source:Source}>):GrammarFamily{
 return {lexicalPorts:[headSource,nounSource,perSource,rollingTerm,perWord,singleVisit,initialModifier],phraseRules:[
  deriveUnary({id:"bound.stated-single-occurrence",input:singleVisit,out,assign:{kind:literal("count")},selectedInputs:"left",
   realize:(_f,t)=>receipt(t.value,{n:1,unit:"1",source:t.value},{count:1},{quantity:{value:1,unit:"1"}})}),
  deriveUnary({id:"bound.bare-operator",input:headSource,out:header,assign:{mode:fromLeft("mode")},selectedInputs:"left",realize:(_f,h)=>h.value}),
  deriveBinary({id:"bound.introduced-upper",left:headSource,right:headSource,out:header,leftRequires:[isOneOf(slot(headSource,"mode"),"for","total")],
   rightRequires:[is(slot(headSource,"mode"),"upper")],assign:{mode:literal("upper")},selectedInputs:"both",realize:(_f,l,r)=>through(l.value,r.value)}),
  deriveBinary({id:"bound.punctuated-upper",left:punctuationPort,right:headSource,out:header,leftRequires:[isOneOf(slot(punctuationPort,"kind"),"comma","semicolon")],
   rightRequires:[is(slot(headSource,"mode"),"upper")],assign:{mode:literal("upper")},selectedInputs:"right",realize:(_f,_l,r)=>r.value}),
  deriveBinary({id:"bound.cardinal-occurrences",left:magnitude,right:nounSource,out:q,rightRequires:[is(slot(nounSource,"count"),true)],leftRequires:[is(slot(magnitude,"integral"),"yes"),is(slot(magnitude,"upperPositive"),true)],
   assign:{sort:literal("visits"),precision:fromLeft("precision")},selectedInputs:"both",realize:(_f,n,c)=>({n:n.value.value??n.value.range!.low,high:n.value.range?.high,unit:"1",source:through(n.value.source,c.value)})}),
  deriveUnary({id:"bound.medicine-quantity",input:bareMeasure,out:q,requires:[is(slot(bareMeasure,"visitClassifier"),false),is(slot(bareMeasure,"positive"),true)],
   assign:{sort:literal("amount"),precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,v)=>({n:v.value.dose!.value??v.value.dose!.range!.low!,high:v.value.dose!.range?.high,unit:v.value.dose!.unit!,source:v.value.source})}),
  deriveBinary({id:"bound.operator-selects-quantity",left:header,right:q,out:bound,assign:{mode:fromLeft("mode"),sort:fromRight("sort"),precision:fromRight("precision")},
   selectedInputs:"both",realize:(f,h,n)=>({mode:f.mode,sort:f.sort,governor:h.value,q:n.value})}),
  // A first-course extent closes at its actual end or at an original then
  // transition. An open complement "of the month"/"after surgery" cannot
  // become an order-relative treatment duration merely by dropping its anchor.
  deriveUnary({id:"bound.following-sequence-boundary",input:connectivePort,out:followingTransition,requires:[is(slot(connectivePort,"kind"),"then")],
   assign:{},selectedInputs:"none",realize:()=>undefined}),
  deriveBinary({id:"bound.initial-course-governor",left:header,right:initialModifier,out:initialHead,leftRequires:[is(slot(header,"mode"),"for")],
   assign:{},selectedInputs:"both",realize:(_f,h,m)=>({...through(h.value,m.value),kind:m.value.kind})}),
  deriveBinary({id:"bound.initial-course-unit",left:initialHead,right:originalUnit,out:courseSpan,fromRegion:initialRightEdge,rightRequires:[is(slot(originalUnit,"implicitSingle"),true)],
   assign:{precision:literal("point"),basis:fromRight("basis"),integral:literal("yes")},selectedInputs:"both",realize:(_f,h,u)=>qualifiedExtent(h.value.kind,courseMagnitude({value:1,unit:u.value.unit,source:u.value.source},h.value))}),
  // The same authored For + Duration can fill a treatment-course slot or
  // the selected administration's contact-duration slot. Seconds do not
  // thereby become a repeating interval or a whole-course prescription.
  deriveBinary({id:"time.for-duration",left:header,right:originalDuration,out:statedDuration,leftRequires:[is(slot(header,"mode"),"for")],assign:{precision:fromRight("precision"),basis:fromRight("basis"),integral:fromRight("integral"),interval:fromRight("interval")},selectedInputs:"both",realize:(_f,h,t)=>courseLength(t.value,h.value)}),
  deriveUnary({id:"bound.course-span",input:statedDuration,out:courseSpan,requires:[is(slot(statedDuration,"interval"),true)],assign:{precision:fromLeft("precision"),basis:fromLeft("basis"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"action.select-contact-duration",left:actionSlots,right:statedDuration,out:openActionSlots,weight:1,
   leftRequires:[is(slot(actionSlots,"durationValence"),"contact"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"selectedRuntime"),false)],
   rightRequires:[is(slot(statedDuration,"basis"),"elapsed")],assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",
   realize:(_f,a,t)=>discharge({action:a.value},{source:t.value.lexicalSource!,argument:t.value.daughters![0].argument},R.Duration).action}),
  deriveBinary({id:"bound.initial-course-span",left:initialHead,fromRegion:initialRightEdge,right:duration,out:courseSpan,assign:{precision:fromRight("precision"),basis:fromRight("basis"),integral:fromRight("integral")},selectedInputs:"both",realize:(_f,h,t)=>qualifiedExtent(h.value.kind,courseLength(t.value,h.value))}),
  ordinaryCourseSpan(out),
  deriveUnary({id:"bound.whole-course-count",input:bound,out,requires:[isOneOf(slot(bound,"mode"),"total","for"),is(slot(bound,"sort"),"visits"),is(slot(bound,"precision"),"point")],
   assign:{kind:literal("count")},selectedInputs:"left",realize:(_f,v)=>{const {governor:h,q:n}=v.value;return receipt(h,n,{count:n.n},{quantity:{value:n.n,unit:"1"}});}}),
  deriveUnary({id:"bound.restricted-visit-count",input:bound,out:occurrenceCeiling,requires:[is(slot(bound,"mode"),"upper"),is(slot(bound,"sort"),"visits"),is(slot(bound,"precision"),"point")],
   assign:{scope:literal("total")},selectedInputs:"left",realize:(_f,v)=>{const {governor:h,q:n}=v.value;return receipt(h,n,{countMax:n.n},{quantity:{value:n.n,unit:"1",comparator:"<="}});}}),
  ...([["total","count"],["period","limit"]] as const).map(([scope,kind])=>deriveUnary({id:"bound.scheduled-visit-ceiling/"+scope,input:occurrenceCeiling,out,
   requires:[is(slot(occurrenceCeiling,"scope"),scope)],assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,v)=>v.value})),
  deriveUnary({id:"bound.per-word",input:perWord,out:denominator,assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
  deriveUnary({id:"bound.selects-window-governor",input:perSource,out:windowHead,assign:{bare:fromLeft("bare"),rolling:fromLeft("rolling")},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"bound.governed-window-modifier",left:perSource,right:rollingTerm,out:windowHead,assign:{bare:fromRight("bare"),rolling:literal(true)},
   selectedInputs:"both",realize:(_f,m,q)=>through(m.value,q.value)}),
  deriveBinary({id:"bound.per-unit",left:windowHead,right:unit,out:dimensionedWindow,leftRequires:[is(slot(windowHead,"bare"),true)],assign:{rolling:fromLeft("rolling"),basis:fromRight("basis")},selectedInputs:"both",
   realize:(_f,m,u)=>({n:1,unit:u.value.unit,source:through(m.value,u.value.source)})}),
  deriveBinary({id:"bound.per-measure",left:windowHead,right:duration,out:dimensionedWindow,rightRequires:[is(slot(duration,"precision"),"point")],assign:{rolling:fromLeft("rolling"),basis:fromRight("basis")},selectedInputs:"both",
   realize:(_f,m,t)=>{const v=t.value.magnitude!;return {n:v.value,unit:v.unit,source:through(m.value,v.source)};}}),
  deriveUnary({id:"bound.ordinary-period",input:dimensionedWindow,out:denominator,requires:[is(slot(dimensionedWindow,"rolling"),false)],assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveUnary({id:"bound.rolling-elapsed-period",input:dimensionedWindow,out:denominator,requires:[is(slot(dimensionedWindow,"rolling"),true),is(slot(dimensionedWindow,"basis"),"elapsed")],assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveUnary({id:"bound.rolling-civil-period",input:dimensionedWindow,out:civilRolling,requires:[is(slot(dimensionedWindow,"rolling"),true),isOneOf(slot(dimensionedWindow,"basis"),"fixed-civil","calendar")],assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveUnary({id:"bound.time-denominator",input:denominator,out:namedScope,assign:{basis:literal("period")},selectedInputs:"left",
   realize:(_f,p)=>({basis:"period" as const,source:p.value.source,period:p.value})}),
  deriveBinary({id:"bound.administration-denominator",left:perSource,right:nounSource,out:namedScope,
   leftRequires:[is(slot(perSource,"bare"),true),is(slot(perSource,"rolling"),false)],assign:{basis:literal("administration")},selectedInputs:"both",
   realize:(_f,p,n)=>({basis:"administration" as const,source:through(p.value,n.value)})}),
  deriveBinary({id:"bound.number-with-period",left:bound,right:namedScope,out:scopedMaximum,leftRequires:[is(slot(bound,"mode"),"upper")],
   assign:{basis:fromRight("basis"),sort:fromLeft("sort"),precision:fromLeft("precision")},selectedInputs:"both",realize:(_f,b,p)=>({...b.value,scope:p.value,end:p.value.source})}),
  deriveBinary({id:"bound.governor-selects-period",left:header,right:namedScope,out:scopedHeader,leftRequires:[is(slot(header,"mode"),"upper")],
   assign:{basis:fromRight("basis")},selectedInputs:"both",realize:(_f,h,p)=>({governor:h.value,scope:p.value})}),
  deriveBinary({id:"bound.receives-numerator",left:scopedHeader,right:q,out:scopedMaximum,assign:{basis:fromLeft("basis"),sort:fromRight("sort"),precision:fromRight("precision")},selectedInputs:"both",
   realize:(f,h,n)=>({...h.value,mode:"upper" as const,sort:f.sort,q:n.value,end:n.value.source})}),
  deriveUnary({id:"bound.selected-period-scope",input:scopedMaximum,out:periodBound,requires:[is(slot(scopedMaximum,"basis"),"period")],
   assign:{sort:fromLeft("sort"),precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,m)=>({...m.value,period:(m.value.scope as Extract<Denominator,{basis:"period"}>).period})}),
  deriveUnary({id:"bound.maximum-per-administration",input:scopedMaximum,out,requires:[is(slot(scopedMaximum,"basis"),"administration"),is(slot(scopedMaximum,"sort"),"amount"),is(slot(scopedMaximum,"precision"),"point")],
   assign:{kind:literal("limit")},selectedInputs:"left",realize:(_f,b)=>{const {q:n,governor:h,end}=b.value;
    return receipt(h,n,{maxDosePerAdministration:[{amount:n.n,unit:n.unit}]},{quantity:{value:n.n,unit:n.unit,comparator:"<="}},end);}}),
  ...(["visits","amount"] as const).map(sort=>deriveBinary({id:"bound.compact-unit-period/"+sort,left:header,right:measuredQuotient,out:periodBound,
   leftRequires:[is(slot(header,"mode"),"upper")],rightRequires:[is(slot(measuredQuotient,"sort"),sort),...(sort==="visits"?[is(slot(measuredQuotient,"integral"),"yes")]:[])],
   assign:{sort:literal(sort),precision:fromRight("precision")},selectedInputs:"both",realize:(_f,h,v)=>{const {n,u}=v.value;
    return {mode:"upper" as const,sort,governor:h.value,q:{n:n.value??n.range!.low,high:n.range?.high,unit:u.unit.unit,source:through(n.source,u.source)},
     period:{n:u.unit.period,unit:u.unit.periodUnit,source:u.source},end:u.source};}})),
  ...reviewAdministrationMaximum(scopedMaximum),
  ...reviewOnlyLimits(header,bound,periodBound,civilRolling),
  deriveUnary({id:"bound.restricted-visits-per-period",input:periodBound,out:occurrenceCeiling,requires:[is(slot(periodBound,"precision"),"point"),is(slot(periodBound,"sort"),"visits")],
   assign:{scope:literal("period")},selectedInputs:"left",realize:(_f,b)=>{const {q:n,governor:h,period:p,end}=b.value;
    return receipt(h,n,{occurrenceCap:{max:n.n,period:p.n,periodUnit:p.unit}},{quantity:{value:n.n,unit:"1",comparator:"<="}},end);}}),
  deriveUnary({id:"bound.maximum-per-period",input:periodBound,out,requires:[is(slot(periodBound,"precision"),"point"),is(slot(periodBound,"sort"),"amount")],
   assign:{kind:literal("limit")},selectedInputs:"left",realize:(_f,b)=>{const {q:n,governor:h,period:p,end}=b.value;
    return receipt(h,n,{maxDosePerPeriod:[{amount:n.n,unit:n.unit,period:p.n,periodUnit:p.unit}]},{quantity:{value:n.n,unit:n.unit,comparator:"<="}},end);}})
 ]};
}
