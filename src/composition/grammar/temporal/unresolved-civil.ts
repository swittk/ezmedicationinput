import {clinicalSourceRegion} from "../program/source-region";
import {terminalTimeRole} from "./exception";
import {civilDayStart,civilDayEdge} from "./civil-day-origin";
/** A real calendar governor may select an underived name even when its civil
 * date is not known. Retain the authored boundary on its own prescription;
 * a name has no effective day and cannot create an appointment. */
import {boundedPort,deriveBinary,deriveUnary,fromLeft,slot,declaredLexical,lexicalVocabulary,lexRead,tokenText} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {Source} from "../action/terms";
import {unclassifiedWords} from "../nominal/source";
import {nominalDeterminer} from "../nominal/determiner";
import {partitive} from "../quantity/measurement";
import type {TimeValue} from "./values";
import {TimeSlot} from "./values";
import type {TimingAtom} from "./intersection";
import {AdviceArgumentRole} from "../../../types";
import type {Token} from "../../../parser-state";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {literalSpelling} from "../../lexical-spelling";
import type {RelativeCivilDateLexicon,MedicationDateRelation as Rel} from "../../../date-interpretation";
function extent(l:Source,r:Source):Source{const range={start:l.range.start,end:r.range.end};return {...l,last:r.last,range,text:l.input.slice(range.start,range.end)};}
const head=boundedPort<{},Source>("calendar.relational-date-head",{});
const of=boundedPort<{},Source>("calendar.date-reference-complement",{});
type Ref=Source&{readonly daysAfterOrder?:number};
const np=boundedPort<{},Ref>("calendar.referenced-civil-date",{});
function meaning(h:Source,n:Ref,start:boolean,rule:string):TimeValue{
   const source=extent(h,n),{range,text}=source,offset=n.daysAfterOrder;
   const schedule=offset!==undefined&&start?civilDayStart(offset,range):{sourceRanges:[range]};
   const boundary=offset!==undefined?civilDayEdge(start?offset:offset+1):{anchor:"unresolved" as const,description:text,selectedEventSpan:{...range}};
   return {lexicalSource:source,range,schedule,slots:start?TimeSlot.Start:TimeSlot.End,origins:[h.first,n.first,n.last],
    ...(!(offset!==undefined&&start)?{calendarRestriction:{...(start?{courseStart:boundary}:{courseEnd:boundary}),localRanges:[range],evidence:[{rule,kind:"course-boundary" as const,ranges:[range]}]}}:{}),
    daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text,span:range,authoredPhrase:true}}]};
 }
export function referencedCivilGrammar(heads:Port<{kind:TimingAtom;inclusiveBound:boolean},{rel:Rel;source:Source}>,out:Port<{readonly kind:TimingAtom},TimeValue>,locale:string,lex?:RelativeCivilDateLexicon){
 const rows=(lex?.referenceNouns??[]).map(surface=>({surface,words:lexVocabulary(surface,{locale}).map(w=>w.lower)}));
 const entries=lexicalVocabulary<typeof rows[number],Token>(rows,x=>x.words,tokenText<Token>("lower"));
 const noun=boundedPort<{},Source>("calendar.original-reference-noun",{},declaredLexical(entries,{},lexRead("source"),{source:"occurrence",spelling:literalSpelling({text:["surface"],caseFold:true,mode:"fold-whitespace"})}));
 const ds=(lex?.deicticDays??[]).map(d=>({...d,words:lexVocabulary(d.surface,{locale}).map(w=>w.lower)}));
 const dt=lexicalVocabulary<typeof ds[number],Token>(ds,x=>x.words,tokenText<Token>("lower"));
 const day=boundedPort<{},Source&{daysAfterOrder:number}>("calendar.original-deictic-day",{},declaredLexical(dt,{},
  {realize:({match,source})=>({...source as Source,daysAfterOrder:match.row.daysAfterOrder})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],caseFold:true,mode:"fold-whitespace"})}));
 return {lexicalPorts:[noun,day],phraseRules:[
  deriveBinary({id:"calendar.governed-deictic-day",left:heads,right:day,out,leftRequires:[is(slot(heads,"inclusiveBound"),true)],assign:{kind:fromLeft("kind")},selectedInputs:"both",realize:(f,h,n)=>meaning(h.value.source,n.value,f.kind==="date-start","calendar.governed-deictic-day")}),
  deriveUnary({id:"calendar.bare-reference-noun",input:noun,out:head,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"calendar.determined-reference-noun",left:nominalDeterminer,right:noun,out:head,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>extent(d.value,n.value)}),
  deriveBinary({id:"calendar.reference-complement-position",left:head,right:partitive,out:of,assign:{},selectedInputs:"both",realize:(_f,n,g)=>extent(n.value,g.value)}),
  deriveBinary({id:"calendar.date-of-unknown-event",left:of,right:unclassifiedWords,out:np,assign:{},selectedInputs:"both",realize:(_f,h,n)=>extent(h.value,n.value)}),
  deriveUnary({id:"calendar.unknown-date-name",input:unclassifiedWords,out:np,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  ...closedRules("start"),...closedRules("end")
 ]};
 function closedRules(role:"start"|"end"){
   const closed=boundedPort<{},TimeValue>("calendar.terminal-referenced-"+role,{});
   return [deriveBinary({id:"calendar.governed-reference-"+role,left:heads,right:np,out:closed,fromRegion:clinicalSourceRegion.suffix,leftRequires:[is(slot(heads,"inclusiveBound"),true),is(slot(heads,"kind"),role==="start"?"date-start":"date-end")],assign:{},selectedInputs:"both",realize:(_f,h,n)=>meaning(h.value.source,n.value,role==="start","calendar.governed-reference-"+role)}),
    ...terminalTimeRole(role,closed,"calendar.terminal-"+role,"calendar.time-with-terminal-"+role)];
  }
}
