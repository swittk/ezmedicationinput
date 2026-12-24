import {indexedEndRule} from "./treatment-position";
import {referencedCivilGrammar} from "./unresolved-civil";
import {onward} from "./phase-reference";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,lexRead,lexConst,literal,oneOf,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {originalTokenTuple} from "../../vocabulary";
import {is,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {TimingAtom} from "./intersection";
import {timeSlots,type TimeValue} from "./values";
import {calendarDateSchedule} from "../../../hpsg/calendar-date-feature";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {temporalDateRelations,calendarDateLexicon} from "../../../hpsg/lexical-classes.json";
import {getMedicationLexerLocalePack} from "../../../lexer/locale";
import {dateLexicalFeatures} from "../../../date-interpretation";
import type {MedicationDateRelation as Rel,resolveOriginalDateLiteral} from "../../../date-interpretation";
import {AdviceArgumentRole as Role,AdviceRelation,type AdviceArgument,type ParseOptions} from "../../../types";
import {literalSpelling} from "../../lexical-spelling";

type DateReading=NonNullable<ReturnType<typeof resolveOriginalDateLiteral>>;
type DateValue={readonly row:DateReading;readonly source:Source};
const tuple=[["compact date"],["month or day","day or month"],["day or month","month or day","year"],["month","day",",","year"],["numeric part","separator","numeric part","separator","numeric part"]];
// Only a resolved original civil point or start relation can be made open ended.
const dated=boundedPort<{kind:TimingAtom},TimeValue>("calendar.resolved-dated-nominal",{kind:oneOf("date-event","date-start","date-end")});
const date=boundedPort<{free:boolean},DateValue>("calendar.original-date",{free:oneOf(false,true)});
const originalDatePort=(parts:readonly string[],key:string)=>boundedPort<{free:boolean},DateValue>("calendar.literal/"+key,{free:oneOf(false,true)},
 declaredLexical(originalTokenTuple<Token,DateReading>(parts,"originalCalendar",key),{free:lexRead("row","free")},
 {realize:({match,source})=>({row:match.row,source:source as Source})},{source:"occurrence"}));
const stockOperands=tuple.map(parts=>originalDatePort(parts,String(parts.length)));

// The stock calendar provider declares a finite vocabulary modulo whitespace.
// Expand only its literal alternatives, optional groups, boundaries and space
// joins at installation. Never interpret an arbitrary registered regex as a
// similar stock spelling. Context-dependent custom expressions need a literal
// provider of their own before they can be registered for this operation.
function forms(pattern:string):string[]{
 let i=0;function union():string[]{const all:string[]=[];let acc=[""];
  while(i<pattern.length&&pattern[i]!==")"){
   if(pattern[i]==="|"){i++;all.push(...acc);acc=[""];continue;}
   let term:string[];
   if(pattern.slice(i,i+3)==="(?:"){i+=3;term=union();if(pattern[i++]!==")")throw Error("Invalid date-head group");}
   else if(pattern.slice(i,i+2)==="\\b"){i+=2;term=[""];}
   else if(pattern.slice(i,i+3)==="\\s+"){i+=3;term=[" "];}
   else if(pattern.slice(i,i+3)==="\\s*"){i+=3;term=[""," "];}
   else {const c=pattern[i++];if(/[\\()\[\]{}?*+.^$]/u.test(c))throw Error("Nonliteral date head");term=[c];}
   if(pattern[i]==="?"){i++;term=["",...term];}
   const joined:string[]=[];for(const l of acc)for(const r of term)joined.push(l+r);acc=joined;
  }return [...all,...acc];
 }return [...new Set(union().map(v=>v.trim()).filter(Boolean))];
}
const STOCK=new Set([temporalDateRelations.startInclusive,temporalDateRelations.startExclusive,temporalDateRelations.endInclusive,temporalDateRelations.endExclusive,calendarDateLexicon.eventLead,calendarDateLexicon.endInclusiveExtra]);
type Head={rel:Rel;kind:TimingAtom;inclusiveBound:boolean;spelling:string;words:string[]};
function originalHeads(locale:string){
 const rows:Head[]=[];
 // Regex-only custom lookaround/backreference inventories are not guessed.
 // Caller-supplied custom calendar meanings still use the original date resolver.
 const lexicon=dateLexicalFeatures(locale);
 function add(rel:Rel,spelling:string){const words=lexVocabulary(spelling,{locale}).map(t=>t.lower);
  if(words.length)rows.push({rel,inclusiveBound:rel==="start-inclusive"||rel==="end-inclusive",kind:rel==="event"?"date-event":rel.startsWith("start")?"date-start":"date-end",spelling,words});}
 if(lexicon.governors){for(const {surface,relation} of lexicon.governors)add(relation,surface);}
 else for(const [rel,p]of lexicon.headPatterns){if(STOCK.has(p))for(const spelling of forms(p))add(rel,spelling);}
const table=lexicalVocabulary<Head,Token>(rows,r=>r.words,tokenText<Token>("lower"));
return boundedPort<{kind:TimingAtom;inclusiveBound:boolean},{rel:Rel;source:Source}>("calendar.original-governor",{kind:oneOf("date-event","date-start","date-end"),inclusiveBound:oneOf(false,true)},declaredLexical(table,
 {kind:lexRead("row","kind"),inclusiveBound:lexRead("row","inclusiveBound")},{realize:({match,source})=>({rel:match.row.rel,source:source as Source})},{source:"occurrence",spelling:literalSpelling({text:["spelling"],mode:"fold-whitespace",caseFold:true})}));
}
function meaning(v:DateValue,head?:{rel:Rel;source:Source}):TimeValue{
 const s=v.source,range={start:head?.source.range.start??s.range.start,end:s.range.end},text=s.input.slice(range.start,range.end);
 const schedule={...calendarDateSchedule({...range,sourceText:text,events:[v.row.event],relation:head?.rel??"event",unresolved:false})!,sourceRanges:[range]};
 // The lexical governor and the civil point have separate provenance. An
 // action renderer must not prepend a clock governor to the whole relation.
 const rel=head?.rel,selector=rel==="start-exclusive"?AdviceRelation.After:rel==="end-exclusive"?AdviceRelation.Before:rel==="end-inclusive"?AdviceRelation.Until:rel==="event"?AdviceRelation.On:undefined;
 const argument:AdviceArgument=selector&&!v.row.event.fhirDateTime?{role:Role.Time,span:s.range,text:s.text,normalized:v.row.event.isoDate,relation:selector}:
  {role:Role.Time,span:range,text,...(head?{authoredPhrase:true}:{})};
 return {range,lexicalSource:{...s,range,text,first:head?.source.first??s.first},schedule,slots:timeSlots(schedule),origins:head?[head.source.first,s.first,s.last]:[s.first,s.last],daughters:[{sourceRange:range,value:schedule,argument}]};
}
function continues(date:TimeValue,h:Source):TimeValue{
 const range={start:date.range.start,end:h.range.end},prior=date.schedule;
 const {calendarEvents,...rest}=prior,first=prior.boundsStart??calendarEvents![0].isoDate;
 const schedule={...rest,boundsStart:first,openEndedStart:true as const,sourceRanges:[range]};
 const argument={role:Role.Time,span:range,text:h.input.slice(range.start,range.end)};
 const source=date.lexicalSource!;
 return {...date,range,schedule,lexicalSource:{...source,range,last:h.last,text:argument.text},origins:[...date.origins,h.first],slots:timeSlots(schedule),daughters:[{sourceRange:range,value:schedule,argument}]};
}
export function absoluteDateGrammar(out:Port<{readonly kind:TimingAtom},TimeValue>,options?:ParseOptions):GrammarFamily{
 const locale=options?.locale??"en",heads=originalHeads(locale),layouts=dateLexicalFeatures(locale).namedLayouts;
 const operands=layouts.length?[...stockOperands,...layouts.map((parts,i)=>originalDatePort(parts.map(p=>typeof p==="string"?p:p.literal),"layout"+i))]:stockOperands;
 const pending=referencedCivilGrammar(heads,out,locale,getMedicationLexerLocalePack(locale)?.relativeCivilDates);
 return {lexicalPorts:[...operands,heads,...pending.lexicalPorts],phraseRules:[indexedEndRule(heads,out),...pending.phraseRules,
 ...operands.map(input=>deriveUnary({id:"calendar.date/"+input.id,input,out:date,assign:{free:fromLeft("free")},selectedInputs:"left",realize:(_f,d)=>d.value})),
 deriveUnary({id:"calendar.free-event",input:date,out:dated,requires:[is(slot(date,"free"),true)],assign:{kind:literal("date-event")},selectedInputs:"left",realize:(_f,d)=>meaning(d.value)}),
 deriveBinary({id:"calendar.governed-date",left:heads,right:date,out:dated,assign:{kind:fromLeft("kind")},selectedInputs:"both",realize:(_f,h,d)=>meaning(d.value,h.value)}),
 deriveUnary({id:"calendar.selected-civil-position",input:dated,out,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,d)=>d.value}),
 ...(["date-event","date-start"] as const).map(kind=>deriveBinary({id:"calendar.continues/"+kind,left:dated,right:onward,out,
  leftRequires:[is(slot(dated,"kind"),kind)],rightRequires:[is(slot(onward,"heading"),false),...(kind==="date-event"?[is(slot(onward,"needsStart"),false)]:[])],
  assign:{kind:literal("date-start")},selectedInputs:"both",realize:(_f,d,h)=>continues(d.value,h.value)}))
 ]};
}
