import {boundedPort,deriveUnary,deriveBinary,oneOf,slot,fromLeft,fromRight,
 lexicalVocabulary,declaredLexical,lexRead,lexConst,tokenText} from "../../bounded";
import {originalMatch,sourceOccurrence} from "../../original-source";
import {is,isOneOf,agree} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "../../../locales/event-terms";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {lexInput} from "../../../lexer/lex";
import {EVENT_TIMING_TOKENS} from "../../../maps";
import {FIXED_EVENT_PHRASES,MEAL_RELATION_BY_TOKEN,SLEEP_EVENT_ALIASES,WAKE_EVENT_ALIASES,
 INSTRUCTION_NOMINAL_ARTICLES,EVENT_PREPOSITIONS,CLOCK_LEAD_TOKENS,eventTimingForRelation} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,AdviceRelation,EventTiming} from "../../../types";
import {TimeSlot,type TimeValue} from "./values";

type Source=ReturnType<typeof sourceOccurrence>;
type Relation="before"|"after"|"with";
type License=Relation|"unmarked";
export type MealRelation="before"|"after"|"with";
type MealRole=MealRelation|"none";
const mealRoles=oneOf("none","before","after","with");
function genericMeal(when:EventTiming):MealRole {
 return when===EventTiming["Before Meal"]?"before":when===EventTiming["After Meal"]?"after":when===EventTiming.Meal?"with":"none";
}
type Word={words:readonly string[];license:License;when:EventTiming;meal:MealRole;immediate:boolean};
type Event={source:Source;when:EventTiming};
const roles=oneOf("unmarked","before","after","with"),yes=oneOf(true);
const entries:Word[]=[],registered=new Set<string>();
function row(words:readonly string[],license:License,when:EventTiming){
 const key=JSON.stringify([words,license,when]);if(registered.has(key))return;registered.add(key);entries.push({words,license,when,meal:genericMeal(when),immediate:when===EventTiming.Immediate});
}
function nominal(words:readonly string[],when?:EventTiming){
 if(when)row(words,"unmarked",when);
 for(const rel of ["before","after","with"] as const){
  const r=eventTimingForRelation(when?{timing:when,length:words.length}:undefined,words[0],rel);
  if(r)row(words,rel,r.timing);
 }
}
for(const word of Object.keys(EVENT_TIMING_TOKENS))nominal([word],EVENT_TIMING_TOKENS[word]);
for(const [key,when] of FIXED_EVENT_PHRASES){nominal([key],when);nominal(key.split(/\s+/u),when);}
for(const w of SLEEP_EVENT_ALIASES)nominal([w],EVENT_TIMING_TOKENS[w]);
for(const w of WAKE_EVENT_ALIASES)nominal([w],EVENT_TIMING_TOKENS[w]);
// Compile actual registered wording back into the same original nominal and
// governor relation. The whole rendered label never becomes a sentence parser.
// A role-bearing term ("after sleep") stays selected by After, not a bare Sleep.
for(const table of [EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS])for(const code of Object.keys(table) as EventTiming[]){
 const words=lexInput(table[code]!).map(t=>t.canonical??t.lower);
 if(!words.length)continue;
 const rel=MEAL_RELATION_BY_TOKEN.get(words[0]);let start=0;
 if(rel||EVENT_PREPOSITIONS.has(words[0])||CLOCK_LEAD_TOKENS.has(words[0]))start++;
 if(INSTRUCTION_NOMINAL_ARTICLES.has(words[start]))start++;
 if(start>=words.length)continue;
 row(words.slice(start),rel??"unmarked",code);
}
const fields=tokenText<Token>("canonical","lower");
const events=lexicalVocabulary<Word,Token>(entries,r=>r.words,fields);
// PC/AC are complete meal-timing abbreviations, not productive governors of
// an arbitrary elapsed Duration. Both uses still share the very same row.
const afterHeads=new Set(getAdviceRelationSurfaceForms(AdviceRelation.After));
const relations=lexicalVocabulary<{token:string;role:Relation;elapsed:boolean},Token>(Array.from(MEAL_RELATION_BY_TOKEN,([token,role])=>({
 token,role,elapsed:role==="after"&&afterHeads.has(token)
})),r=>[r.token],fields);
const articles=lexicalVocabulary<string,Token>(Array.from(INSTRUCTION_NOMINAL_ARTICLES),s=>[s],fields);
const word=boundedPort<{role:License;meal:MealRole;immediate:boolean},Event>("event.original-noun",{role:roles,meal:mealRoles,immediate:oneOf(false,true)},declaredLexical(events,{role:lexRead("row","license"),meal:lexRead("row","meal"),immediate:lexRead("row","immediate")},
 {realize:({match,source})=>({source:source as Source,when:match.row.when})},{source:"occurrence"}));
export const eventGovernor=boundedPort<{role:Relation;elapsed:boolean},{source:Source;relation:Relation}>("event.original-relation",{role:roles,elapsed:oneOf(false,true)},declaredLexical(relations,{role:lexRead("row","role"),elapsed:lexRead("row","elapsed")},
 {realize:({match,source})=>({source:source as Source,relation:match.row.role})},{source:"occurrence"}));
const article=boundedPort<{original:true},Source>("event.article",{original:yes},declaredLexical(articles,{original:lexConst(true)},lexRead("source"),{source:"occurrence"}));
const np=boundedPort<{role:License;meal:MealRole;immediate:boolean},Event>("event.nominal",{role:roles,meal:mealRoles,immediate:oneOf(false,true)});
export const bareEvent=boundedPort<{meal:MealRole;immediate:boolean},TimeValue>("event.positive-position",{meal:mealRoles,immediate:oneOf(false,true)});
export const governedEvent=boundedPort<{meal:MealRole},TimeValue>("event.governed-position",{meal:mealRoles});
export const genericMealModifier=boundedPort<{meal:MealRole},{time:TimeValue;relation:MealRelation}>("event.generic-meal-relation",{meal:mealRoles});
function extend(left:Source,right:Source):Source {const range={start:left.range.start,end:right.range.end};
 return {...left,last:right.last,range,text:left.input.slice(range.start,range.end)};}
const relationsToAdvice={before:AdviceRelation.Before,after:AdviceRelation.After,with:AdviceRelation.With};
function complete(s:Source,when:EventTiming,rel?:Relation):TimeValue{
 const range=s.range,schedule={when:[when],sourceRanges:[range]};
 return {lexicalSource:s,schedule,range,slots:TimeSlot.Anchor,origins:[s.first,s.last],daughters:[{value:schedule,sourceRange:range,
  argument:{role:AdviceArgumentRole.Time,span:range,text:s.text,normalized:when,...(rel?{relation:relationsToAdvice[rel]}:{})}}]};
}
/** The original finite nominal advertises the relation selectors it accepts.
 * For instance Before(Sleep) and After(Wake) exist; With(Wake) does not.
 * All meal types select the same relation, regardless of language. */
export const eventGrammar:GrammarFamily={
 lexicalPorts:[word,eventGovernor,article],
 phraseRules:[
  deriveUnary({id:"event.selected-noun",input:word,out:np,assign:{role:fromLeft("role"),meal:fromLeft("meal"),immediate:fromLeft("immediate")},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveBinary({id:"event.determined-noun",left:article,right:word,out:np,assign:{role:fromRight("role"),meal:fromRight("meal"),immediate:fromRight("immediate")},selectedInputs:"both",realize:(_f,a,w)=>({...w.value,source:extend(a.value,w.value.source)})}),
  deriveUnary({id:"event.intrinsic-position",input:np,out:bareEvent,requires:[is(slot(np,"role"),"unmarked")],assign:{meal:fromLeft("meal"),immediate:fromLeft("immediate")},selectedInputs:"left",realize:(_f,n)=>complete(n.value.source,n.value.when)}),
  deriveBinary({id:"event.governed-noun",left:eventGovernor,right:np,out:governedEvent,unify:[agree(slot(eventGovernor,"role"),slot(np,"role"))],assign:{meal:fromRight("meal")},
   selectedInputs:"both",realize:(_f,m,n)=>complete(extend(m.value.source,n.value.source),n.value.when,m.value.relation)}),
  ...[bareEvent,governedEvent].map(input=>deriveUnary({id:"event.generic-meal/"+input.id,input,out:genericMealModifier,
   requires:[isOneOf(slot(input,"meal"),"before","after","with")],assign:{meal:fromLeft("meal")},selectedInputs:"left",realize:(f,t)=>({time:t.value,relation:f.meal as MealRelation})}))
 ]
};
