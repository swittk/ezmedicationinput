import {providerRevision} from "../../../native-callbacks";
import {civilDayStart} from "./civil-day-origin";
import {localizedFamily} from "../../family";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,fromLeft,fromRight,declaredLexical,lexRead,lexicalVocabulary,tokenText,literal} from "../../bounded";
import {is,isOneOf,requiresComplement,type Port} from "../../kernel";
import type {VocabularyMatch} from "../../vocabulary";
import {literalSpelling} from "../../lexical-spelling";
import type {GrammarFamily} from "../../family";
import type {CompositionProgram,ControlMarker} from "../../domain";
import type {Source} from "../action/terms";
import {connectivePort} from "../program/markers";
import {hardBoundaryPort,courseBody,positiveLocalTerm} from "../program/completion";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {resolveCourseLanguage} from "../../../localization-registry";
import type {ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import {EVENT_COURSE_START_LEADS,OPEN_ENDED_MARKERS} from "../../../hpsg/lexical-classes";
export type PhaseOrigin="treatment-start"|"treatment-day-start"|"previous-phase-end"|"previous-phase-next-day";
type PendingOrigin=Exclude<PhaseOrigin,"treatment-start"|"treatment-day-start">;
interface Row {readonly anchor:PhaseOrigin;readonly heading:boolean;readonly spelling:string;readonly parts:readonly string[]}
interface Reference {readonly anchor:PhaseOrigin;readonly source:Source}
export interface Transition extends ControlMarker {readonly reference?:{readonly anchor:PendingOrigin;readonly source:Source}}
const anchors=oneOf("treatment-start","treatment-day-start","previous-phase-end","previous-phase-next-day");
const references=boundedPort<{},Transition>("phase.source-relative-transition",{});
export const transition=boundedPort<{},Transition>("phase.transition-meaning",{});
function pointRelation(r:Reference):Transition{
 return {kind:"then",reference:{anchor:r.anchor as PendingOrigin,source:r.source},sourceRange:r.source.range,key:[r.anchor,r.source.first,r.source.last]};
}
function qualified(m:ControlMarker,r:Transition):Transition{
 return {...r,sourceRange:{start:m.sourceRange.start,end:r.sourceRange.end},key:[m,r]};
}
/** The original terminology denotes a temporal origin. Its complete heading
 * is not punctuation and does not make adjacent wording a medication.
 * Relative origins have genuine predecessor valence. No original number,
 * clock, clinical selection or phase history participates in lexical work. */
const referenceNames=new WeakMap<object,Map<string,{revision:number;forms:ReturnType<typeof referenceRows>}>>();
export function originalReferences(options?:ParseOptions){
 const locale=options?.locale??"en",language=resolveCourseLanguage(locale,options?.i18n);
 let locales=referenceNames.get(language);if(!locales)referenceNames.set(language,locales=new Map());
 const previous=locales.get(locale);if(previous?.revision===providerRevision)return previous.forms;
 const forms=referenceRows(options);locales.set(locale,{revision:providerRevision,forms});return forms;
}
function referenceRows(options?:ParseOptions){
 const words=resolveCourseLanguage(options?.locale??"en",options?.i18n),rows:Row[]=[];
 function entry(anchor:PhaseOrigin,form:string|undefined){if(!form)return;
  for(const heading of [false,true]){const spelling=form.trim()+(heading?":":""),parts=lexVocabulary(spelling,options).map(t=>t.lower);
   if(parts.length&&!rows.some(r=>r.anchor===anchor&&r.spelling===spelling))rows.push({anchor,heading,spelling,parts});}}
 entry("treatment-start",words.treatmentStart);entry("treatment-day-start",words.treatmentDayStart);entry("previous-phase-end",words.afterPreviousPhase);
 entry("previous-phase-end",words.previousPhaseEnd);entry("previous-phase-next-day",words.nextDayAfterPreviousPhase);
 function form(heading:boolean){const forms=rows.filter(r=>r.heading===heading),vocab=lexicalVocabulary<Row,Token>(forms,r=>r.parts,tokenText<Token>("lower"));
 return requiresComplement(boundedPort<{anchor:PhaseOrigin;heading:boolean},Reference>(heading?"phase.original-reference-heading":"phase.original-reference",{anchor:anchors,heading:oneOf(heading)},declaredLexical(vocab,{anchor:lexRead("row","anchor"),heading:lexRead("row","heading")},
 {realize:({match,source}:{match:VocabularyMatch<Token,Row>;source:Source})=>({anchor:match.row.anchor,source})},
 {source:"occurrence",spelling:literalSpelling({mode:"fold-whitespace",text:["spelling"],caseFold:true})})),heading?forms:[]);}
 return {noun:form(false),heading:form(true)};
}
const fromWords=lexicalVocabulary([...EVENT_COURSE_START_LEADS],v=>[v],tokenText<Token>("lower"));
export const courseStartGovernor=boundedPort<{},Source>("phase.from-governor",{},declaredLexical(fromWords,{},{realize:({source}:{source:Source})=>source},{source:"occurrence"}));
type Closing={readonly spelling:string;readonly parts:readonly string[];readonly heading:boolean;readonly needsStart:boolean};
const endings:Closing[]=[];
for(const m of OPEN_ENDED_MARKERS)for(const words of new Set([m.parts.join(" "),m.parts.join("")]))for(const heading of [false,true]){
 const spelling=words+(heading?":":""),parts=lexVocabulary(spelling,{}).map(t=>t.lower);
 if(parts.length&&!endings.some(row=>row.spelling===spelling))endings.push({spelling,parts,heading,needsStart:m.requiresStartRelation===true});
}
const endingLayout={heading:oneOf(false,true),needsStart:oneOf(false,true)};
function endingSource(heading:boolean){
 const table=lexicalVocabulary(endings.filter(e=>e.heading===heading),r=>r.parts,tokenText<Token>("lower"));
 return boundedPort<{heading:boolean;needsStart:boolean},Source>("phase.original-open-end-"+(heading?"heading":"adverb"),endingLayout,declaredLexical(table,
 {heading:lexRead("row","heading"),needsStart:lexRead("row","needsStart")},{realize:({source}:{source:Source})=>source},
 {source:"occurrence",spelling:literalSpelling({mode:"fold-whitespace",text:["spelling"],caseFold:true})}));
}
export const onwardHeading=endingSource(true);
const onwardAdverb=endingSource(false);
export const onward=boundedPort<{heading:boolean;needsStart:boolean},Source>("phase.open-end-marker",endingLayout);
/** Original configured name of the clinical order's reference instant. */
export const treatmentOriginName=boundedPort<{},Source>("phase.named-treatment-origin",{});
const anchored=boundedPort<{anchor:PhaseOrigin},Reference>("phase.open-start",{anchor:anchors});
const scopeHeading=boundedPort<{anchor:PhaseOrigin},Reference>("phase.anchored-heading",{anchor:anchors});
function extent(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
/** A typed previous-stage dependency owns the following original administrations,
 * whether its predecessor is known or explicitly awaiting review. */
export function withPhaseReference(group:CompositionProgram,reference:NonNullable<Transition["reference"]>):CompositionProgram {
  const {anchor,source}=reference,range=source.range,delta={phaseStartReference:anchor,sourceRanges:[range]};
  const members=group.members.map(m=>{
   const s=m.synsem,temporal=s.valence.temporal,occ=m.administration!;
   const value={value:delta,sourceRange:range,...(occ.owner?{owner:occ.owner}:{nominalOwner:occ.nominal}),selectedScope:"administration" as const};
   return {...m,key:[m,reference],synsem:{...s,head:{...s.head,schedule:{...s.head.schedule,phaseStartReference:anchor,
    sourceRanges:[...(s.head.schedule?.sourceRanges??[]),range]}},
    valence:{...s.valence,temporal:{...temporal,constraints:[...(temporal?.constraints??[]),value]}}}};
  });
    return {key:group.key,members,links:group.links};
}
const reported=boundedPort<{},Transition>("phase.reported-unresolved-origin",{});
export function unresolvedPhaseReview(review:Port<{},Source>){
 return [
  deriveBinary({id:"phase.review-of-relative-origin",left:review,right:references,out:reported,atStart:true,assign:{},selectedInputs:"right",realize:(_f,_r,p)=>p.value}),
  deriveBinary({id:"phase.single-unresolved-origin",left:reported,right:positiveLocalTerm,out:courseBody,atStart:true,assign:{tail:literal("qualified")},selectedInputs:"both",realize:(_f,r,g)=>withPhaseReference(g.value,r.value.reference!)})
 ];
}
function registration(options?:ParseOptions):GrammarFamily{
 const {noun:names,heading}=originalReferences(options),origin=scopeHeading;return {lexicalPorts:[names,heading,courseStartGovernor,onwardHeading,onwardAdverb],
 phraseRules:[
  ...[onwardHeading,onwardAdverb].map(input=>deriveUnary({id:"phase.terminal-scope/"+input.id,input,out:onward,assign:{heading:fromLeft("heading"),needsStart:fromLeft("needsStart")},selectedInputs:"left",realize:(_f,e)=>e.value})),
  deriveUnary({id:"phase.treatment-origin-name",input:names,out:treatmentOriginName,
   requires:[is(slot(names,"anchor"),"treatment-start"),is(slot(names,"heading"),false)],assign:{},selectedInputs:"left",realize:(_f,a)=>a.value.source}),
  deriveUnary({id:"phase.named-anchored-heading",input:heading,out:origin,
   assign:{anchor:fromLeft("anchor")},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveBinary({id:"phase.from-point",left:courseStartGovernor,right:names,out:anchored,rightRequires:[is(slot(names,"heading"),false)],
   assign:{anchor:fromRight("anchor")},selectedInputs:"both",realize:(_f,h,p)=>({...p.value,source:extent(h.value,p.value.source)})}),
  deriveBinary({id:"phase.open-ended-extent",left:anchored,right:onwardHeading,out:origin,
   assign:{anchor:fromLeft("anchor")},selectedInputs:"both",realize:(_f,a,e)=>({...a.value,source:extent(a.value.source,e.value)})}),
  deriveBinary({id:"phase.initial-origin",left:origin,right:positiveLocalTerm,out:courseBody,atStart:true,
   leftRequires:[isOneOf(slot(origin,"anchor"),"treatment-start","treatment-day-start")],assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(_f,a,p)=>{
    const term=p.value,day=a.value.anchor==="treatment-day-start";
    return {key:[a.value,term],members:day?term.members.map(m=>{
     const s=m.synsem,schedule=s.head.schedule;
     return schedule?.phaseStartReference||!m.administration?m:{...m,key:[m,a.value],synsem:{...s,head:{...s.head,schedule:{...schedule,...civilDayStart(0,a.value.source.range)}}}};
    }):term.members,links:term.links} as CompositionProgram;}}),
  deriveUnary({id:"phase.relative-origin",input:origin,out:references,requires:[isOneOf(slot(origin,"anchor"),"previous-phase-end","previous-phase-next-day")],
   assign:{},selectedInputs:"left",realize:(_f,a)=>pointRelation(a.value)}),
  deriveUnary({id:"phase.connective-meaning",input:connectivePort,out:transition,requires:[is(slot(connectivePort,"kind"),"then")],assign:{},
   selectedInputs:"left",realize:(_f,m)=>m.value}),
  deriveUnary({id:"phase.relative-meaning",input:references,out:transition,assign:{},selectedInputs:"left",realize:(_f,r)=>r.value}),
  deriveBinary({id:"phase.confirmed-transition",left:connectivePort,right:references,out:transition,leftRequires:[is(slot(connectivePort,"kind"),"then")],
   assign:{},selectedInputs:"both",realize:(_f,m,r)=>qualified(m.value,r.value)}),
  deriveBinary({id:"phase.boundary-relative-origin",left:hardBoundaryPort,right:references,out:transition,
   assign:{},selectedInputs:"both",realize:(_f,m,r)=>qualified({kind:"boundary",sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd},key:[m.value]},r.value)})
 ]};
}
export const phaseReferenceGrammar=localizedFamily(registration,{byLocale:true,catalogKeys:["i18n"],using:registration});
