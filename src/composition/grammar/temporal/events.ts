import {boundedPort,deriveUnary,deriveBinary,oneOf,slot,fromLeft,fromRight,
 lexicalVocabulary,mappedLexical,tokenText} from "../../bounded";
import {originalMatch,sourceOccurrence} from "../../original-source";
import {is,agree} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "../../../locales/event-terms";
import {lexInput} from "../../../lexer/lex";
import {EVENT_TIMING_TOKENS} from "../../../maps";
import {FIXED_EVENT_PHRASES,MEAL_RELATION_BY_TOKEN,SLEEP_EVENT_ALIASES,WAKE_EVENT_ALIASES,
 INSTRUCTION_NOMINAL_ARTICLES,EVENT_PREPOSITIONS,CLOCK_LEAD_TOKENS,eventTimingForRelation} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,AdviceRelation,type EventTiming} from "../../../types";
import {TimeSlot,type TimeValue} from "./values";

type Source=ReturnType<typeof sourceOccurrence>;
type Relation="before"|"after"|"with";
type License=Relation|"unmarked";
type Word={words:readonly string[];license:License;when:EventTiming};
type Event={source:Source;when:EventTiming};
const roles=oneOf("unmarked","before","after","with"),yes=oneOf(true);
const entries:Word[]=[],registered=new Set<string>();
function row(words:readonly string[],license:License,when:EventTiming){
 const key=JSON.stringify([words,license,when]);if(registered.has(key))return;registered.add(key);entries.push({words,license,when});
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
const relations=lexicalVocabulary<[string,Relation],Token>(Array.from(MEAL_RELATION_BY_TOKEN),r=>[r[0]],fields);
const articles=lexicalVocabulary<string,Token>(Array.from(INSTRUCTION_NOMINAL_ARTICLES),s=>[s],fields);
const word=boundedPort<{role:License},Event>("event.original-noun",{role:roles},mappedLexical(events,(m,_c,source:Source)=>({
 facet:{role:m.row.license},value:{source,when:m.row.when}})));
const marker=boundedPort<{role:Relation},{source:Source;relation:Relation}>("event.original-relation",{role:roles},mappedLexical(relations,(m,_c,s:Source)=>({
 facet:{role:m.row[1]},value:{source:s,relation:m.row[1]}})));
const article=boundedPort<{original:true},Source>("event.article",{original:yes},mappedLexical(articles,(_m,_c,s:Source)=>({facet:{original:true},value:s})));
const np=boundedPort<{role:License},Event>("event.nominal",{role:roles});
export const bareEvent=boundedPort<Record<never,never>,TimeValue>("event.positive-position",{});
export const governedEvent=boundedPort<Record<never,never>,TimeValue>("event.governed-position",{});
function extend(left:Source,right:Source):Source {const range={start:left.range.start,end:right.range.end};
 return {...left,last:right.last,range,text:left.input.slice(range.start,range.end)};}
const relationsToAdvice={before:AdviceRelation.Before,after:AdviceRelation.After,with:AdviceRelation.With};
function complete(s:Source,when:EventTiming,rel?:Relation):TimeValue{
 const range=s.range,schedule={when:[when],sourceRanges:[range]};
 return {schedule,range,slots:TimeSlot.Anchor,origins:[s.first,s.last],daughters:[{value:schedule,sourceRange:range,
  argument:{role:AdviceArgumentRole.Time,span:range,text:s.text,normalized:when,...(rel?{relation:relationsToAdvice[rel]}:{})}}]};
}
/** The original finite nominal advertises the relation selectors it accepts.
 * For instance Before(Sleep) and After(Wake) exist; With(Wake) does not.
 * All meal types select the same relation, regardless of language. */
export const eventGrammar:GrammarFamily={
 lexicalPorts:[word,marker,article],
 lexicalReceipts:ctx=>{
  const result=[];
  for(let i=0;i<ctx.limit;i++){
   for(const m of events.at(ctx.tokens,i))if(m.end<=ctx.limit)result.push(originalMatch(ctx,word,m,sourceOccurrence(ctx,"event-vocabulary",i,m.end)));
   for(const m of relations.at(ctx.tokens,i))result.push(originalMatch(ctx,marker,m,sourceOccurrence(ctx,"event-relation",i,m.end)));
   for(const m of articles.at(ctx.tokens,i))result.push(originalMatch(ctx,article,m,sourceOccurrence(ctx,"event-article",i,m.end)));
  }
  return result;
 },
 phraseRules:[
  deriveUnary({id:"event.selected-noun",input:word,out:np,assign:{role:fromLeft("role")},realize:(_f,w)=>w.value}),
  deriveBinary({id:"event.determined-noun",left:article,right:word,out:np,assign:{role:fromRight("role")},realize:(_f,a,w)=>({...w.value,source:extend(a.value,w.value.source)})}),
  deriveUnary({id:"event.intrinsic-position",input:np,out:bareEvent,requires:[is(slot(np,"role"),"unmarked")],assign:{},realize:(_f,n)=>complete(n.value.source,n.value.when)}),
  deriveBinary({id:"event.governed-noun",left:marker,right:np,out:governedEvent,unify:[agree(slot(marker,"role"),slot(np,"role"))],assign:{},
   realize:(_f,m,n)=>complete(extend(m.value.source,n.value.source),n.value.when,m.value.relation)})
 ]
};
