import {boundedPort,deriveUnary,deriveBinary,oneOf,slot,fromLeft,fromRight,literal,
 lexicalVocabulary,declaredLexical,lexRead,lexConst,tokenText} from "../../bounded";
import type {Source} from "../action/terms";
import {is,isOneOf,agree,type Field,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "../../../locales/event-terms";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {EVENT_TIMING_TOKENS} from "../../../maps";
import {FIXED_EVENT_PHRASES,MEAL_RELATION_BY_TOKEN,SLEEP_EVENT_ALIASES,WAKE_EVENT_ALIASES,
 MEAL_TIMING_BY_RELATION,mealTimingForRelation,INSTRUCTION_NOMINAL_ARTICLES,EVENT_PREPOSITIONS,CLOCK_LEAD_TOKENS,eventTimingForRelation} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,AdviceRelation,EventTiming} from "../../../types";
import {originalDuration} from "./period-port";
import {fixedIntervalMinutes,DOSE_TARGET_EVENT_MEMBERS} from "../../../timing-period";
import {TimeSlot,type TimeValue} from "./values";

type Relation="before"|"after"|"with";
type License=Relation|"unmarked";
export type MealRelation="before"|"after"|"with";
type MealRole=MealRelation|"none";
const mealRoles=oneOf("none","before","after","with");
function genericMeal(when:EventTiming):MealRole {
 return when===EventTiming["Before Meal"]?"before":when===EventTiming["After Meal"]?"after":when===EventTiming.Meal?"with":"none";
}
type NamedMeal=EventTiming.Breakfast|EventTiming.Lunch|EventTiming.Dinner;
type PositionMeal=NamedMeal|"none";
const namedMeals=[EventTiming.Breakfast,EventTiming.Lunch,EventTiming.Dinner]as const;
const mealPositions=oneOf("none",...namedMeals),dayparts=new Map<EventTiming,NamedMeal>(),specificMeals=new Map<EventTiming,NamedMeal>();
// The existing clinical daypart registry defines which named meal can refine
// each source position. This is not a correspondence between assumed hours.
for(const [day,members] of DOSE_TARGET_EVENT_MEMBERS){
 const meal=namedMeals.find(n=>members.indexOf(n)>=0);if(!meal)continue;
 for(const m of members)if(m===day||m.startsWith(day+"."))dayparts.set(m,meal);
}
dayparts.set(EventTiming.Night,EventTiming.Dinner);
for(const mapping of MEAL_TIMING_BY_RELATION.values())for(const meal of namedMeals){const event=mapping.get(meal);if(event)specificMeals.set(event,meal);}
type Word={positionMeal:PositionMeal;bareDaypart:boolean;words:readonly string[];license:License;when:EventTiming;meal:MealRole;immediate:boolean};
type Event={source:Source;when:EventTiming};
const roles=oneOf("unmarked","before","after","with"),yes=oneOf(true);
const entries:Word[]=[],registered=new Set<string>();
function row(words:readonly string[],license:License,when:EventTiming){
 const key=JSON.stringify([words,license,when]);if(registered.has(key))return;registered.add(key);entries.push({words,license,when,positionMeal:dayparts.get(when)??specificMeals.get(when)??"none",bareDaypart:license==="unmarked"&&dayparts.has(when),meal:genericMeal(when),immediate:when===EventTiming.Immediate});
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
 const words=lexVocabulary(table[code]!).map(t=>t.canonical??t.lower);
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
const beforeHeads=new Set(getAdviceRelationSurfaceForms(AdviceRelation.Before));
const relations=lexicalVocabulary<{token:string;role:Relation;physicalRelation:"before"|"after"|"none"},Token>(Array.from(MEAL_RELATION_BY_TOKEN,([token,role])=>({
 token,role,physicalRelation:role==="before"&&beforeHeads.has(token)?"before":role==="after"&&afterHeads.has(token)?"after":"none"
})),r=>[r.token],fields);
const articles=lexicalVocabulary<string,Token>(Array.from(INSTRUCTION_NOMINAL_ARTICLES),s=>[s],fields);
const word=boundedPort<{role:License;meal:MealRole;immediate:boolean;positionMeal:PositionMeal;bareDaypart:boolean},Event>("event.original-noun",{role:roles,meal:mealRoles,immediate:oneOf(false,true),positionMeal:mealPositions,bareDaypart:oneOf(false,true)},declaredLexical(events,{role:lexRead("row","license"),meal:lexRead("row","meal"),immediate:lexRead("row","immediate"),positionMeal:lexRead("row","positionMeal"),bareDaypart:lexRead("row","bareDaypart")},
 {realize:({match,source})=>({source:source as Source,when:match.row.when})},{source:"occurrence"}));
export const eventGovernor=boundedPort<{role:Relation;physicalRelation:"before"|"after"|"none"},{source:Source;relation:Relation}>("event.original-relation",{role:roles,physicalRelation:oneOf("before","after","none")},declaredLexical(relations,{role:lexRead("row","role"),physicalRelation:lexRead("row","physicalRelation")},
 {realize:({match,source})=>({source:source as Source,relation:match.row.role})},{source:"occurrence"}));
const genuineGoverned=boundedPort<{role:Relation;meal:MealRole;positionMeal:PositionMeal},TimeValue>("event.original-governed-position",{role:roles,meal:mealRoles,positionMeal:mealPositions});
export const originalDaypart=boundedPort<{positionMeal:PositionMeal},TimeValue>("event.original-daypart",{positionMeal:mealPositions});
const article=boundedPort<{original:true},Source>("event.article",{original:yes},declaredLexical(articles,{original:lexConst(true)},lexRead("source"),{source:"occurrence"}));
const np=boundedPort<{role:License;meal:MealRole;immediate:boolean;positionMeal:PositionMeal;bareDaypart:boolean},Event>("event.nominal",{role:roles,meal:mealRoles,immediate:oneOf(false,true),positionMeal:mealPositions,bareDaypart:oneOf(false,true)});
const genuineBare=boundedPort<{meal:MealRole;immediate:boolean},TimeValue>("event.unmarked-nominal",{meal:mealRoles,immediate:oneOf(false,true)});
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
function refined(first:TimeValue,second:TimeValue,when:EventTiming,relation?:AdviceRelation):TimeValue{
 const source=extend(first.lexicalSource!,second.lexicalSource!),v=complete(source,when),d=v.daughters![0];
 const schedule={...v.schedule,sourceRanges:[first.range,second.range]};
 return {...v,schedule,daughters:[{...d,value:schedule,argument:{...d.argument,relation}}],origins:[...first.origins,...second.origins]};
}
/** A physical displacement modifies the original directional event, not
 * the period, treatment duration, or frequency of the administered drug. The
 * before/after event code itself supplies direction in the interchange model. */
function displace(event:TimeValue,elapsed:TimeValue,front:boolean):TimeValue{
 const m=elapsed.magnitude!,e=event.lexicalSource!,source=front?extend(m.source,e):extend(e,m.source);
 const low=fixedIntervalMinutes(m.value,m.unit)!,high=m.high===undefined?undefined:fixedIntervalMinutes(m.high,m.unit)!;
 const schedule={...event.schedule,...(high===undefined?{offset:low}:{offsetMin:low,offsetMax:high}),sourceRanges:[source.range]};
 const child=event.daughters![0],quantity=high===undefined?{value:m.value,unit:m.unit}:{range:{low:m.value,high:m.high!},unit:m.unit};
 return {...event,lexicalSource:source,range:source.range,schedule,origins:front?[...elapsed.origins,...event.origins]:[...event.origins,...elapsed.origins],
  daughters:[{value:schedule,sourceRange:source.range,argument:{...child.argument,text:source.text,span:source.range,quantity}}]};
}
const directional=[isOneOf(slot(genuineGoverned,"role"),"before","after")],physical=[is(slot(originalDuration,"basis"),"elapsed")];
function genericMealRule<I extends object>(input:Port<I,TimeValue>,id:string,role:Field<I,MealRole>){
 return deriveUnary({id:"event.generic-meal/"+id,input,out:genericMealModifier,requires:[isOneOf(role,"before","after","with")],
  assign:{meal:fromLeft("meal")},selectedInputs:"left",realize:(f,t)=>({time:t.value,relation:f.meal as MealRelation})});
}
/** The original finite nominal advertises the relation selectors it accepts.
 * For instance Before(Sleep) and After(Wake) exist; With(Wake) does not.
 * All meal types select the same relation, regardless of language. */
export const eventGrammar:GrammarFamily={
 lexicalPorts:[word,eventGovernor,article],
 phraseRules:[
  deriveUnary({id:"event.selected-noun",input:word,out:np,assign:{role:fromLeft("role"),meal:fromLeft("meal"),immediate:fromLeft("immediate"),positionMeal:fromLeft("positionMeal"),bareDaypart:fromLeft("bareDaypart")},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveBinary({id:"event.determined-noun",left:article,right:word,out:np,assign:{role:fromRight("role"),meal:fromRight("meal"),immediate:fromRight("immediate"),positionMeal:fromRight("positionMeal"),bareDaypart:fromRight("bareDaypart")},selectedInputs:"both",realize:(_f,a,w)=>({...w.value,source:extend(a.value,w.value.source)})}),
  deriveUnary({id:"event.intrinsic-position",input:np,out:genuineBare,requires:[is(slot(np,"role"),"unmarked")],assign:{meal:fromLeft("meal"),immediate:fromLeft("immediate")},selectedInputs:"left",realize:(_f,n)=>complete(n.value.source,n.value.when)}),
  deriveUnary({id:"event.bare-position",input:genuineBare,out:bareEvent,assign:{meal:fromLeft("meal"),immediate:fromLeft("immediate")},selectedInputs:"left",realize:(_f,e)=>e.value}),
  deriveBinary({id:"event.governed-noun",left:eventGovernor,right:np,out:genuineGoverned,unify:[agree(slot(eventGovernor,"role"),slot(np,"role"))],assign:{role:fromLeft("role"),meal:fromRight("meal"),positionMeal:fromRight("positionMeal")},
   selectedInputs:"both",realize:(_f,m,n)=>complete(extend(m.value.source,n.value.source),n.value.when,m.value.relation)}),
  deriveBinary({id:"event.elapsed-before-position",left:originalDuration,right:genuineGoverned,out:governedEvent,
   leftRequires:physical,rightRequires:directional,assign:{meal:fromRight("meal")},selectedInputs:"both",realize:(_f,m,e)=>displace(e.value,m.value,true)}),
  deriveBinary({id:"event.elapsed-after-position",left:genuineGoverned,right:originalDuration,out:governedEvent,
   leftRequires:directional,rightRequires:physical,assign:{meal:fromLeft("meal")},selectedInputs:"both",realize:(_f,e,m)=>displace(e.value,m.value,false)}),
  deriveUnary({id:"event.governed-position",input:genuineGoverned,out:governedEvent,assign:{meal:fromLeft("meal")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"event.daypart-nominal",input:np,out:originalDaypart,requires:[is(slot(np,"bareDaypart"),true)],assign:{positionMeal:fromLeft("positionMeal")},selectedInputs:"left",realize:(_f,n)=>complete(n.value.source,n.value.when)}),
  deriveBinary({id:"event.matching-daypart-meal",left:originalDaypart,right:genuineGoverned,out:bareEvent,
   unify:[agree(slot(originalDaypart,"positionMeal"),slot(genuineGoverned,"positionMeal"))],rightRequires:[isOneOf(slot(genuineGoverned,"positionMeal"),...namedMeals)],
   assign:{meal:literal("none"),immediate:literal(false)},selectedInputs:"both",realize:(_f,d,m)=>refined(d.value,m.value,m.value.schedule.when![0],m.value.daughters?.[0].argument.relation)}),
  ...[false,true].map(front=>front?
   deriveBinary({id:"event.meal-before-daypart",left:genericMealModifier,right:originalDaypart,out:bareEvent,assign:{meal:literal("none"),immediate:literal(false)},selectedInputs:"both",
    realize:(_f,m,d)=>refined(m.value.time,d.value,mealTimingForRelation(m.value.relation,dayparts.get(d.value.schedule.when![0])!)!,relationsToAdvice[m.value.relation])}):
   deriveBinary({id:"event.meal-after-daypart",left:originalDaypart,right:genericMealModifier,out:bareEvent,assign:{meal:literal("none"),immediate:literal(false)},selectedInputs:"both",
    realize:(_f,d,m)=>refined(d.value,m.value.time,mealTimingForRelation(m.value.relation,dayparts.get(d.value.schedule.when![0])!)!,relationsToAdvice[m.value.relation])})),
  genericMealRule(genuineBare,bareEvent.id,slot(genuineBare,"meal")),genericMealRule(genuineGoverned,governedEvent.id,slot(genuineGoverned,"meal"))
 ]
};
