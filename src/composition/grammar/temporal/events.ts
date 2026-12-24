import {originalInstructionConceptForms,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import type {ParseOptions,MedicationInstructionConceptDefinition,AdviceArgument} from "../../../types";
import {literalSpelling} from "../../lexical-spelling";
import {daypartDomain} from "./clock-domain";
import {DOSE_TARGET_DAYPART_CLOCK_RANGES} from "../../../timing-period";
import {boundedPort,deriveUnary,deriveBinary,oneOf,slot,fromLeft,fromRight,literal,
 lexicalVocabulary,declaredLexical,lexRead,lexConst,tokenText} from "../../bounded";
import type {CanonicalEventNoun} from "../../../types";
import type {Source} from "../action/terms";
import {is,isOneOf,agree,type Field,type Port} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "../../../locales/event-terms";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {EVENT_TIMING_TOKENS} from "../../../maps";
import {FIXED_EVENT_PHRASES,MEAL_RELATION_BY_TOKEN,SLEEP_EVENT_ALIASES,WAKE_EVENT_ALIASES,
 FOOD_EVENT_ALIASES,MEAL_TIMING_BY_RELATION,mealTimingForRelation,INSTRUCTION_NOMINAL_ARTICLES,EVENT_PREPOSITIONS,CLOCK_LEAD_TOKENS,eventTimingForRelation} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,AdviceRelation,EventTiming,FhirPeriodUnit} from "../../../types";
import {offsetMeasure,offsetQualifier,offsetMeasureRules,elapsedDisplacement,displacementQuantity} from "./elapsed-displacement";
import {DOSE_TARGET_EVENT_MEMBERS} from "../../../timing-period";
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
type Word={protectSurface?:boolean;translations?:Record<string,string>;surface?:string;definition?:MedicationInstructionConceptDefinition;sharedMeal?:NamedMeal;shareable:boolean;compoundMeal:boolean;positionMeal:PositionMeal;bareDaypart:boolean;domain:EventTiming|null;words:readonly string[];license:License;when:EventTiming;meal:MealRole;immediate:boolean};
type Event={noun?:CanonicalEventNoun["noun"];argument?:AdviceArgument;source:Source;when:EventTiming;compoundMeal:boolean;sharedMeal?:NamedMeal};
const roles=oneOf("unmarked","before","after","with"),yes=oneOf(true);

// Canonical daypart aliases need not be interchangeable inside a compound
// noun. Record which physical noun complements the lexical provider actually
// licenses for each meal head (e.g. a bare evening vs a full time phrase).
const mealHeadComplements=new Map<string,Set<string>>();
function rowsOfEvents(){
 const entries:Word[]=[],registered=new Set<string>();
 function row(words:readonly string[],license:License,when:EventTiming,surface?:string,definition?:MedicationInstructionConceptDefinition){
  const key=JSON.stringify([words,license,when,surface]);if(registered.has(key))return;
  registered.add(key);
  entries.push({words,license,when,surface,definition,shareable:false,
   domain:license==="unmarked"&&DOSE_TARGET_DAYPART_CLOCK_RANGES.has(when)?when:null,
   compoundMeal:words.length>1&&FOOD_EVENT_ALIASES.has(words[0])&&specificMeals.has(when),
   positionMeal:dayparts.get(when)??specificMeals.get(when)??"none",bareDaypart:license==="unmarked"&&dayparts.has(when),
   meal:genericMeal(when),immediate:when===EventTiming.Immediate});
 }
 function nominal(words:readonly string[],when?:EventTiming,surface?:string,definition?:MedicationInstructionConceptDefinition){
  if(when)row(words,"unmarked",when,surface,definition);
  for(const rel of ["before","after","with"] as const){
   const r=eventTimingForRelation(when?{timing:when,length:words.length}:undefined,surface===undefined?words[0]:undefined,rel);
   if(r)row(words,rel,r.timing,surface,definition);
  }
 }
 return {entries,row,nominal};
}
const stock=rowsOfEvents(),{entries,row,nominal}=stock;
type DisplayForms=Map<string,string[]>;
const preferredByRole=new Map<string,DisplayForms>();
const labelKey=(w:Pick<Word,"license"|"when">)=>w.license+"/"+w.when;
function preferred(license:License,when:EventTiming,locale:string,surface:string){
 const key=labelKey({license,when}),languages=preferredByRole.get(key)??new Map<string,string[]>();
 if(!preferredByRole.has(key))preferredByRole.set(key,languages);
 const forms=languages.get(locale);if(forms){if(forms.indexOf(surface)<0)forms.push(surface);}else languages.set(locale,[surface]);
}
for(const word of Object.keys(EVENT_TIMING_TOKENS))nominal([word],EVENT_TIMING_TOKENS[word]);
for(const [key,when] of FIXED_EVENT_PHRASES){nominal([key],when);nominal(key.split(/\s+/u),when);}
for(const w of SLEEP_EVENT_ALIASES)nominal([w],EVENT_TIMING_TOKENS[w]);
for(const w of WAKE_EVENT_ALIASES)nominal([w],EVENT_TIMING_TOKENS[w]);
// Compile actual registered wording back into the same original nominal and
// governor relation. The whole rendered label never becomes a sentence parser.
// A role-bearing term ("after sleep") stays selected by After, not a bare Sleep.
for(const [locale,table] of [["en",EN_EVENT_POSITION_TERMS],["th",TH_EVENT_POSITION_TERMS]] as const)for(const code of Object.keys(table) as EventTiming[]){
 const text=table[code]!,spelling=lexVocabulary(text),words=spelling.map(t=>t.canonical??t.lower);
 if(!words.length)continue;
 const rel=MEAL_RELATION_BY_TOKEN.get(words[0]);let start=0;
 if(rel||EVENT_PREPOSITIONS.has(words[0])||CLOCK_LEAD_TOKENS.has(words[0]))start++;
 if(INSTRUCTION_NOMINAL_ARTICLES.has(words[start]))start++;
 if(start>=words.length)continue;
 if(words.length-start===2&&FOOD_EVENT_ALIASES.has(words[start])&&specificMeals.has(code)){
  const head=spelling[start].lower,complement=spelling[start+1].lower;
  const terms=mealHeadComplements.get(head);if(terms)terms.add(complement);else mealHeadComplements.set(head,new Set([complement]));
 }
 row(words.slice(start),rel??"unmarked",code);
 preferred(rel??"unmarked",code,locale,text.slice(spelling[start].sourceStart));
}
// If the preferred stock name is occupied, another *registered* noun of
// exactly the same valence and event can still render it in that language.
// The administered or selected event is never chosen by this preference.
for(const surface of Object.keys(EVENT_TIMING_TOKENS)){
 const when=EVENT_TIMING_TOKENS[surface];if(surface===when.toLowerCase())continue;
 preferred("unmarked",when,"en",surface);
 for(const rel of ["before","after","with"] as const){
  const code=eventTimingForRelation({timing:when,length:1},surface,rel)?.timing;
  if(code)preferred(rel,code,"en",surface);
 }
}
// Only the same registered noun/meaning that supplies all three licensed
// governed readings may discharge a heterogeneous list of relation heads.
function qualifySharedNouns(entries:Word[]){
 const paradigms=new Map<string,Map<NamedMeal,Partial<Record<Relation,EventTiming>>>>();
 for(const w of entries)if(w.license!=="unmarked"&&w.positionMeal!=="none"){
  // Tokenized lexical rows have no embedded NUL; this key is formed only
  // while compiling the finite source vocabulary, never during a parse.
  const spelling=(w.surface??w.words.join("\u0000"));let readings=paradigms.get(spelling);
  if(!readings)paradigms.set(spelling,readings=new Map());
  const known=readings.get(w.positionMeal)??{};known[w.license]=w.when;readings.set(w.positionMeal,known);
 }
 for(const w of entries)if(w.license==="with"&&w.positionMeal!=="none"){
  const meal=w.positionMeal,v=paradigms.get((w.surface??w.words.join("\u0000")))?.get(meal);
  if(v&&(["before","after","with"] as const).every(r=>v[r]!==undefined&&v[r]===mealTimingForRelation(r,meal))){
   w.shareable=true;w.sharedMeal=meal;
  }
 }
}
qualifySharedNouns(entries);
const fields=tokenText<Token>("canonical","lower");

// PC/AC are complete meal-timing abbreviations, not productive governors of
// an arbitrary elapsed Duration. Both uses still share the very same row.
const afterHeads=new Set(getAdviceRelationSurfaceForms(AdviceRelation.After));
const beforeHeads=new Set(getAdviceRelationSurfaceForms(AdviceRelation.Before));
const relations=lexicalVocabulary<{token:string;role:Relation;physicalRelation:"before"|"after"|"none"},Token>(Array.from(MEAL_RELATION_BY_TOKEN,([token,role])=>({
 token,role,physicalRelation:role==="before"&&beforeHeads.has(token)?"before":role==="after"&&afterHeads.has(token)?"after":"none"
})),r=>[r.token],fields);
const articles=lexicalVocabulary<string,Token>(Array.from(INSTRUCTION_NOMINAL_ARTICLES),s=>[s],fields);
const stockSpellings=new Map<string,Word[]>();
for(const w of entries){const key=w.words.join("\u0000"),prior=stockSpellings.get(key);if(prior)prior.push(w);else stockSpellings.set(key,[w]);}
function eventWord(options?:ParseOptions){
 let rows:Word[]=entries,spelling:ReturnType<typeof literalSpelling>|undefined;
 if(options?.instructionConceptMap){
  const custom=rowsOfEvents(),overrides=new Set<string>(),shadowed=new Set<EventTiming>();
  const aliases=new Map<string,MedicationInstructionConceptDefinition>();
  for(const hit of originalInstructionConceptForms(options))if(hit.configured)aliases.set(hit.surface,hit.definition);
  for(const [surface,definition] of aliases){
   overrides.add(surface);
   const physical=lexVocabulary(surface,options).map(t=>t.canonical??t.lower);
   for(const w of stockSpellings.get(physical.join("\u0000"))??[])shadowed.add(w.when);
   if(definition.role!==AdviceArgumentRole.Time||definition.eventTiming===undefined||definition.impliedArgument)continue;
   if(physical.length)custom.nominal(physical,definition.eventTiming,surface,definition);
  }
  if(overrides.size){
   qualifySharedNouns(custom.entries);
   for(const row of custom.entries){
    const d=row.definition!;
    for(const locale of Object.keys(d.i18n??{})){const label=d.i18n![locale];
     const target=aliases.get(label.trim().toLowerCase());
     if(target&&target.role===d.role&&target.eventTiming===d.eventTiming&&target.code===d.code&&
        target.coding?.system===d.coding?.system&&target.coding?.code===d.coding?.code)(row.translations??={})[locale]=label;
    }
   }
   const labels=new Map<string,Record<string,string>>();
   rows=entries.map(w=>{
    if(!shadowed.has(w.when))return w;
    const key=labelKey(w);let translations=labels.get(key);
    if(!translations){
     translations={};labels.set(key,translations);
     for(const [locale,forms] of preferredByRole.get(key)??[]){const allowed=forms.find(form=>!aliases.has(form.toLowerCase()));if(allowed)translations[locale]=allowed;}
    }
    return {...w,protectSurface:true,translations};
   }).concat(custom.entries);
   spelling=literalSpelling({text:["surface"],mode:"separated-words",caseFold:true,shadowedWords:overrides,originalOverlay:true});
  }
 }
 const events=lexicalVocabulary<Word,Token>(rows,r=>r.words,fields);
return boundedPort<{role:License;meal:MealRole;immediate:boolean;positionMeal:PositionMeal;bareDaypart:boolean;domain:EventTiming|null;shareable:boolean},Event>("event.original-noun",{role:roles,meal:mealRoles,immediate:oneOf(false,true),positionMeal:mealPositions,bareDaypart:oneOf(false,true),domain:daypartDomain,shareable:oneOf(false,true)},declaredLexical(events,{role:lexRead("row","license"),meal:lexRead("row","meal"),immediate:lexRead("row","immediate"),positionMeal:lexRead("row","positionMeal"),bareDaypart:lexRead("row","bareDaypart"),domain:lexRead("row","domain"),shareable:lexRead("row","shareable")},
 {realize:({match,source})=>{
  const s=source as Source,w=match.row,argument=w.definition?argumentFromConceptDefinition(w.definition,s.text):undefined;
  return {source:s,when:w.when,compoundMeal:w.compoundMeal,sharedMeal:w.sharedMeal,argument,
   noun:argument||w.protectSurface?{text:s.text,coding:argument?.codings,i18n:w.translations}:undefined};
 }},{source:"occurrence",spelling}));
}
export const eventGovernor=boundedPort<{role:Relation;physicalRelation:"before"|"after"|"none"},{source:Source;relation:Relation}>("event.original-relation",{role:roles,physicalRelation:oneOf("before","after","none")},declaredLexical(relations,{role:lexRead("row","role"),physicalRelation:lexRead("row","physicalRelation")},
 {realize:({match,source})=>({source:source as Source,relation:match.row.role})},{source:"occurrence"}));
const genuineGoverned=boundedPort<{role:Relation;meal:MealRole;positionMeal:PositionMeal},TimeValue>("event.original-governed-position",{role:roles,meal:mealRoles,positionMeal:mealPositions});
export const originalDaypart=boundedPort<{positionMeal:PositionMeal},TimeValue>("event.original-daypart",{positionMeal:mealPositions});
const article=boundedPort<{original:true},Source>("event.article",{original:yes},declaredLexical(articles,{original:lexConst(true)},lexRead("source"),{source:"occurrence"}));
const np=boundedPort<{role:License;meal:MealRole;immediate:boolean;positionMeal:PositionMeal;bareDaypart:boolean;domain:EventTiming|null;shareable:boolean},Event>("event.nominal",{role:roles,meal:mealRoles,immediate:oneOf(false,true),positionMeal:mealPositions,bareDaypart:oneOf(false,true),domain:daypartDomain,shareable:oneOf(false,true)});
export type SharedEventNoun={noun?:CanonicalEventNoun["noun"];argument?:AdviceArgument;source:Source;meal:NamedMeal;compoundMeal:boolean};
export const sharedEventNoun=boundedPort<{},SharedEventNoun>("event.nominal-selecting-governors",{});
export function selectOriginalEvent(h:{source:Source;relation:MealRelation;measure?:TimeValue},n:SharedEventNoun):TimeValue{
 const when=mealTimingForRelation(h.relation,n.meal)!,original=originalMeal({source:n.source,when,compoundMeal:n.compoundMeal,argument:n.argument,noun:n.noun},h);
 const t=h.measure?displace(original,h.measure,true):original;
 const ranges=[...(h.measure?[h.measure.range]:[]),h.source.range,n.source.range],schedule={...t.schedule,sourceRanges:ranges},d=t.daughters![0];
 return {...t,schedule,daughters:[{...d,value:schedule,argument:{...d.argument,text:[h.measure?.lexicalSource?.text,h.source.text,n.source.text].filter(v=>v!==undefined).join(" ")}}]};
}
const genuineBare=boundedPort<{meal:MealRole;immediate:boolean;domain:EventTiming|null},TimeValue>("event.unmarked-nominal",{meal:mealRoles,immediate:oneOf(false,true),domain:daypartDomain});
export const bareEvent=boundedPort<{meal:MealRole;immediate:boolean;domain:EventTiming|null},TimeValue>("event.positive-position",{meal:mealRoles,immediate:oneOf(false,true),domain:daypartDomain});
export const governedEvent=boundedPort<{meal:MealRole;displaced:boolean},TimeValue>("event.governed-position",{meal:mealRoles,displaced:oneOf(true,false)});
/** The same declared concept is eligible whichever locale supplied its wording.
 * A caller owning a spelling for another meaning does not nominate immediacy. */
export function eventImmediacy(options?:ParseOptions):GrammarFamily{
 const rows=[...originalInstructionConceptForms(options)].filter(x=>x.definition.code==="immediacy");
 const words=lexicalVocabulary(rows,r=>lexVocabulary(r.surface,options).map(t=>t.lower),tokenText<Token>("lower"));
 const immediate=boundedPort<{},Source>("event.original-immediacy-qualifier",{},declaredLexical(words,{},lexRead("source"),
   {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
 return {lexicalPorts:[immediate],phraseRules:[
  deriveUnary({id:"event.explicit-zero-offset",input:immediate,out:offsetMeasure,assign:{},selectedInputs:"left",realize:(_f,x)=>({
   range:x.value.range,lexicalSource:x.value,magnitude:{value:0,unit:FhirPeriodUnit.Minute,source:x.value},origins:[x.value.first],slots:0,schedule:{}})})]};
}
export interface MealModifier {readonly time:TimeValue;readonly relation:MealRelation}
export const genericMealModifier=boundedPort<{meal:MealRole},MealModifier>("event.generic-meal-relation",{meal:mealRoles});
function extend(left:Source,right:Source):Source {const range={start:left.range.start,end:right.range.end};
 return {...left,last:right.last,range,text:left.input.slice(range.start,range.end)};}
const relationsToAdvice={before:AdviceRelation.Before,after:AdviceRelation.After,with:AdviceRelation.With};
function complete(s:Source,when:EventTiming,rel?:Relation,noun?:CanonicalEventNoun["noun"]):TimeValue{
 const range=s.range,schedule={when:[when],sourceRanges:[range],...(noun?{eventNouns:[{when,noun,relation:rel}]}:{})};
 return {lexicalSource:s,schedule,range,slots:TimeSlot.Anchor,origins:[s.first,s.last],daughters:[{value:schedule,sourceRange:range,
  argument:{role:AdviceArgumentRole.Time,span:range,text:s.text,normalized:when,...(rel?{relation:relationsToAdvice[rel]}:{})}}]};
}
function originalMeal(n:Event,governor?:NonNullable<TimeValue["mealArgument"]>["governor"]):TimeValue{
 let t=complete(governor?extend(governor.source,n.source):n.source,n.when,governor?.relation,n.noun);
 if(n.argument){const d=t.daughters![0];t={...t,daughters:[{...d,argument:{...n.argument,...d.argument,normalized:n.argument.normalized??d.argument.normalized}}]};}
 // An openly selected meal noun is a real complement. A bare daypart can
 // supply its registered corresponding meal in a nominal coordination, but
 // it is never reinterpreted if it already has its own position preposition.
 const meal=specificMeals.get(n.when)??dayparts.get(n.when);
 return meal?{...t,mealArgument:{meal,noun:n.source,requiresMealHead:dayparts.has(n.when)||undefined,
  governor:governor&&{...governor,compoundMealHead:n.compoundMeal?n.source.first:undefined}}}:t;
}
export function sharedMealGovernor(){
 let governor:NonNullable<TimeValue["mealArgument"]>["governor"];
 return (t:TimeValue):TimeValue=>{
  const m=t.mealArgument;
  if(!m){governor=undefined;return t;}
  if(m.governor){governor=m.governor;return t;}
  // An independently governed outside position is not an elliptical noun.
  if(t.range.start!==m.noun.range.start||t.range.end!==m.noun.range.end){governor=undefined;return t;}
  if(!governor)return t;
  if(m.requiresMealHead&&(!governor.compoundMealHead||m.noun.first!==m.noun.last||
     !mealHeadComplements.get(governor.compoundMealHead.lower)?.has(m.noun.first.lower))){governor=undefined;return t;}
  const when=mealTimingForRelation(governor.relation,m.meal);if(!when){governor=undefined;return t;}
  // Keep the consequent noun's own span. Sharing its selected governor is
  // not a claim to an intervening alternative's words or source interval.
  const v=complete(m.noun,when,governor.relation,t.schedule.eventNouns?.[0]?.noun);
  const measure=governor.displacement,origins=[governor.source.first,...(m.requiresMealHead?[governor.compoundMealHead!]:[]),...v.origins];
  if(!measure)return {...v,mealArgument:{...m,governor},origins};
  const schedule={...v.schedule,...elapsedDisplacement(measure),sourceRanges:[measure.source.range,m.noun.range]},d=v.daughters![0];
  return {...v,mealArgument:{...m,governor},schedule,origins:[measure.source.first,...origins],
   daughters:[{...d,value:schedule,argument:{...d.argument,quantity:displacementQuantity(measure)}}]};
 };
}
function refined(first:TimeValue,second:TimeValue,when:EventTiming,relation?:AdviceRelation):TimeValue{
 const source=extend(first.lexicalSource!,second.lexicalSource!),v=complete(source,when),d=v.daughters![0];
 const schedule={...v.schedule,sourceRanges:[first.range,second.range]};
 return {...v,schedule,daughters:[{...d,value:schedule,argument:{...d.argument,relation}}],origins:[...first.origins,...second.origins]};
}
/** One original relation qualifies a meal-eligible daypart. In a selected
 * noun group the same modifier is shared; each named position retains its own
 * original noun span rather than claiming the adjacent sibling's words. */
export function qualifiedDaypart(d:TimeValue,m:MealModifier,front:boolean,shared=false):TimeValue{
 const when=mealTimingForRelation(m.relation,dayparts.get(d.schedule.when![0])!)!,relation=relationsToAdvice[m.relation];
 if(!shared)return front?refined(m.time,d,when,relation):refined(d,m.time,when,relation);
 const value=complete(d.lexicalSource!,when),child=value.daughters![0],ranges=front?[m.time.range,d.range]:[d.range,m.time.range],schedule={...value.schedule,sourceRanges:ranges};
 return {...value,schedule,daughters:[{...child,value:schedule,argument:{...child.argument,relation}}],origins:[...d.origins,...m.time.origins]};
}
/** A physical displacement modifies the original directional event, not
 * the period, treatment duration, or frequency of the administered drug. The
 * before/after event code itself supplies direction in the interchange model. */
function displace(event:TimeValue,elapsed:TimeValue,front:boolean):TimeValue{
 const m=elapsed.magnitude!,e=event.lexicalSource!,source=front?extend(m.source,e):extend(e,m.source);
 const schedule={...event.schedule,...elapsedDisplacement(m),sourceRanges:[source.range]};
 const child=event.daughters![0],quantity=displacementQuantity(m);
 const meal=event.mealArgument,governor=meal?.governor;
 return {...event,mealArgument:meal&&governor?{...meal,governor:{...governor,displacement:m}}:meal,lexicalSource:source,range:source.range,schedule,origins:front?[...elapsed.origins,...event.origins]:[...event.origins,...elapsed.origins],
  daughters:[{value:schedule,sourceRange:source.range,argument:{...child.argument,text:source.text,span:source.range,quantity}}]};
}
const directional=[isOneOf(slot(genuineGoverned,"role"),"before","after")];
function genericMealRule<I extends object>(input:Port<I,TimeValue>,id:string,role:Field<I,MealRole>){
 return deriveUnary({id:"event.generic-meal/"+id,input,out:genericMealModifier,requires:[isOneOf(role,"before","after","with")],
  assign:{meal:fromLeft("meal")},selectedInputs:"left",realize:(f,t)=>({time:t.value,relation:f.meal as MealRelation})});
}
/** The original finite nominal advertises the relation selectors it accepts.
 * For instance Before(Sleep) and After(Wake) exist; With(Wake) does not.
 * All meal types select the same relation, regardless of language. */
function buildEvents(word:ReturnType<typeof eventWord>):GrammarFamily{return {
 lexicalPorts:[word,eventGovernor,article,offsetQualifier],
 phraseRules:[...offsetMeasureRules,
  deriveUnary({id:"event.selected-noun",input:word,out:np,assign:{role:fromLeft("role"),meal:fromLeft("meal"),immediate:fromLeft("immediate"),positionMeal:fromLeft("positionMeal"),bareDaypart:fromLeft("bareDaypart"),domain:fromLeft("domain"),shareable:fromLeft("shareable")},selectedInputs:"left",realize:(_f,w)=>w.value}),
  deriveBinary({id:"event.determined-noun",left:article,right:word,out:np,assign:{role:fromRight("role"),meal:fromRight("meal"),immediate:fromRight("immediate"),positionMeal:fromRight("positionMeal"),bareDaypart:fromRight("bareDaypart"),domain:fromRight("domain"),shareable:fromRight("shareable")},selectedInputs:"both",realize:(_f,a,w)=>({...w.value,source:extend(a.value,w.value.source)})}),
  deriveUnary({id:"event.multi-governor-nominal",input:np,out:sharedEventNoun,requires:[is(slot(np,"shareable"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>({source:n.value.source,meal:n.value.sharedMeal!,compoundMeal:n.value.compoundMeal,argument:n.value.argument,noun:n.value.noun})}),
  deriveUnary({id:"event.intrinsic-position",input:np,out:genuineBare,requires:[is(slot(np,"role"),"unmarked")],assign:{meal:fromLeft("meal"),immediate:fromLeft("immediate"),domain:fromLeft("domain")},selectedInputs:"left",realize:(_f,n)=>originalMeal(n.value)}),
  deriveUnary({id:"event.bare-position",input:genuineBare,out:bareEvent,assign:{meal:fromLeft("meal"),immediate:fromLeft("immediate"),domain:fromLeft("domain")},selectedInputs:"left",realize:(_f,e)=>e.value}),
  deriveBinary({id:"event.governed-noun",left:eventGovernor,right:np,out:genuineGoverned,unify:[agree(slot(eventGovernor,"role"),slot(np,"role"))],assign:{role:fromLeft("role"),meal:fromRight("meal"),positionMeal:fromRight("positionMeal")},
   selectedInputs:"both",realize:(_f,m,n)=>originalMeal(n.value,m.value)}),
  deriveBinary({id:"event.elapsed-before-position",left:offsetMeasure,right:genuineGoverned,out:governedEvent,
   rightRequires:directional,assign:{meal:fromRight("meal"),displaced:literal(true)},selectedInputs:"both",realize:(_f,m,e)=>displace(e.value,m.value,true)}),
  deriveBinary({id:"event.elapsed-after-position",left:genuineGoverned,right:offsetMeasure,out:governedEvent,
   leftRequires:directional,assign:{meal:fromLeft("meal"),displaced:literal(true)},selectedInputs:"both",realize:(_f,e,m)=>displace(e.value,m.value,false)}),
  deriveUnary({id:"event.governed-position",input:genuineGoverned,out:governedEvent,assign:{meal:fromLeft("meal"),displaced:literal(false)},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"event.daypart-nominal",input:np,out:originalDaypart,requires:[is(slot(np,"bareDaypart"),true)],assign:{positionMeal:fromLeft("positionMeal")},selectedInputs:"left",realize:(_f,n)=>complete(n.value.source,n.value.when)}),
  deriveBinary({id:"event.matching-daypart-meal",left:originalDaypart,right:genuineGoverned,out:bareEvent,
   unify:[agree(slot(originalDaypart,"positionMeal"),slot(genuineGoverned,"positionMeal"))],rightRequires:[isOneOf(slot(genuineGoverned,"positionMeal"),...namedMeals)],
   assign:{meal:literal("none"),immediate:literal(false),domain:literal(null)},selectedInputs:"both",realize:(_f,d,m)=>refined(d.value,m.value,m.value.schedule.when![0],m.value.daughters?.[0].argument.relation)}),
  ...[false,true].map(front=>front?
   deriveBinary({id:"event.meal-before-daypart",left:genericMealModifier,right:originalDaypart,out:bareEvent,assign:{meal:literal("none"),immediate:literal(false),domain:literal(null)},selectedInputs:"both",
    realize:(_f,m,d)=>qualifiedDaypart(d.value,m.value,true)}):
   deriveBinary({id:"event.meal-after-daypart",left:originalDaypart,right:genericMealModifier,out:bareEvent,assign:{meal:literal("none"),immediate:literal(false),domain:literal(null)},selectedInputs:"both",
    realize:(_f,d,m)=>qualifiedDaypart(d.value,m.value,false)})),
  genericMealRule(genuineBare,bareEvent.id,slot(genuineBare,"meal")),genericMealRule(genuineGoverned,governedEvent.id,slot(genuineGoverned,"meal"))
 ]
 };}
const stockEventGrammar=buildEvents(eventWord());
export function eventGrammar(options?:ParseOptions):GrammarFamily{
 return options?.instructionConceptMap?buildEvents(eventWord(options)):stockEventGrammar;
}
