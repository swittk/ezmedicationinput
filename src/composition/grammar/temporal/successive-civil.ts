/** A following civil day depends on the preceding phase; it is not a
 * 24-hour delay or an implicitly repeated course. A bare daypart specifies
 * the position on this day without supplying a clinic clock here. */
import {boundedPort,deriveBinary,deriveUnary,literal,fromLeft,fromRight,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {is,present,type Port} from "../../kernel";
import {NEXT_DAY_MODIFIERS,NEXT_DAY_PHRASES} from "../../../hpsg/lexical-classes";
import {originalTimeWord,wordTable} from "./word-ports";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {bareEvent} from "./events";
import {nominalDeterminer} from "../nominal/determiner";
import {standingTime,roleEquations} from "./intersection";
import {TimeSlot,type TimeValue} from "./values";
import {AdviceArgumentRole,FhirPeriodUnit,type EventTiming} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
type Qualifier={source:Source;part?:TimeValue};
import type {UnitBasis} from "./treatment-cycle";
import {clockDomainNoun,refinedCivilClock,daypartDomain} from "./clock-domain";
const shift=originalTimeWord<{},Source,string>("civil.original-successor-modifier",{},wordTable([...NEXT_DAY_MODIFIERS],x=>x),{},(_r,s)=>s).port;
type Phrase=typeof NEXT_DAY_PHRASES[number];
const dayExpression=originalTimeWord<{},Source,Phrase>("civil.registered-following-day",{},lexicalVocabulary<Phrase,Token>(NEXT_DAY_PHRASES,r=>r.parts,tokenText<Token>("lower")),{},(_r,s)=>s).port;
const raw=boundedPort<{domain:EventTiming|null},Qualifier>("civil.successor-nominal",{domain:daypartDomain}),np=boundedPort<{domain:EventTiming|null},Qualifier>("civil.determined-successor",{domain:daypartDomain});
const span=(a:Source,b:Source):Source=>{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};};
function selected({source,part}:Qualifier):TimeValue{
 const {range,text}=source,schedule:HpsgScheduleFeature={...(part?.schedule??{}),phaseStartReference:"previous-phase-next-day",duration:1,durationUnit:FhirPeriodUnit.Day,sourceRanges:[range]};
 return {range,slots:TimeSlot.Start|TimeSlot.Course|(part?TimeSlot.Anchor:0),lexicalSource:source,origins:[source.first,source.last],schedule,
 daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text,span:range,authoredPhrase:true}}]};
}
export function successiveCivilDayRules(day:Port<{original:true;basis:UnitBasis;interval:boolean;implicitSingle:boolean;civilDay:boolean},{unit:FhirPeriodUnit;source:Source}>){
 return {lexicalPorts:[shift,dayExpression],phraseRules:[
 deriveBinary({id:"civil.next-original-day",left:shift,right:day,out:raw,rightRequires:[is(slot(day,"civilDay"),true)],assign:{domain:literal(null)},selectedInputs:"both",realize:(_f,q,d)=>({source:span(q.value,d.value.source)})}),
 deriveBinary({id:"civil.next-original-daypart",left:shift,right:bareEvent,out:raw,rightRequires:[present(slot(bareEvent,"domain"))],assign:{domain:fromRight("domain")},selectedInputs:"both",realize:(_f,q,d)=>({source:span(q.value,d.value.lexicalSource!),part:d.value})}),
 deriveUnary({id:"civil.original-compact-successor",input:dayExpression,out:np,assign:{domain:literal(null)},selectedInputs:"left",realize:(_f,d)=>({source:d.value})}),
 deriveUnary({id:"civil.bare-successor",input:raw,out:np,assign:{domain:fromLeft("domain")},selectedInputs:"left",realize:(_f,d)=>d.value}),
 deriveBinary({id:"civil.successor-noun-phrase",left:nominalDeterminer,right:raw,out:np,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{domain:fromRight("domain")},selectedInputs:"both",realize:(_f,h,d)=>({...d.value,source:span(h.value,d.value.source)})}),
 deriveUnary({id:"civil.following-named-clock-domain",input:np,out:clockDomainNoun,requires:[present(slot(np,"domain"))],assign:{geometry:fromLeft("domain"),relativeDay:literal(true)},selectedInputs:"left",realize:(_f,n)=>selected(n.value)}),
 deriveUnary({id:"civil.clock-on-following-day",input:refinedCivilClock,out:standingTime,requires:[is(slot(refinedCivilClock,"relativeDay"),true)],assign:roleEquations(k=>literal(k==="position"||k==="start"||k==="course")),selectedInputs:"left",realize:(_f,c)=>({...c.value,slots:TimeSlot.Start|TimeSlot.Course|TimeSlot.Clock})}),
 ...[false,true].map(pos=>deriveUnary({id:"civil.following-day"+(pos?"/named-position":""),input:np,out:standingTime,requires:[pos?present(slot(np,"domain")):is(slot(np,"domain"),null)],assign:roleEquations(k=>literal(k==="start"||k==="course"||k==="position"&&pos)),selectedInputs:"left",realize:(_f,d)=>selected(d.value)}))
 ]};
}
