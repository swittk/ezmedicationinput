import {boundedPort,declaredLexical,deriveBinary,lexicalVocabulary,literal,slot,tokenText} from "../../bounded";
import {is} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {listAdviceRelationDefinitions} from "../../../relation-terminology";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R,type AdviceRelation} from "../../../types";
import {unclassifiedWords} from "./source";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {discharge} from "../action/discharge";
import type {Source,LocalNominal} from "../action/terms";

/** An independently registered temporal governor may select an untreated
 * ordinary activity name. The noun is local written advice, never a clock,
 * an elapsed duration or a new prescription. Known typed spans remain with
 * the original meal, clock, course, dose, location or predicate source. */
type Row={surface:string;words:string[];relation:AdviceRelation};
const rows:Row[]=[];
for(const def of listAdviceRelationDefinitions())if(def.grammar.activityFallback){
 const forms=new Set([...def.actionSurfaces,...def.adviceSurfaces]);
 for(const locale of Object.keys(def.localeLexemes))for(const e of def.localeLexemes[locale]??[])if(!e.onlyBefore?.length)forms.add(e.surface);
 for(const surface of forms){const words=lexInput(surface).map(t=>t.lower);if(words.length)rows.push({surface,words,relation:def.relation});}
}
const table=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
const gov=boundedPort<{},{source:Source;relation:AdviceRelation}>("activity.nominal-governor",{},declaredLexical<typeof table,{},Source,{source:Source;relation:AdviceRelation}>(table,{},
 {realize:({match,source})=>({source,relation:match.row.relation})},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
const argument=boundedPort<{},LocalNominal>("activity.governed-literal",{});
export const originalActivity={lexicalPorts:[gov],phraseRules:[
 deriveBinary({id:"activity.govern-local-nominal",left:gov,right:unclassifiedWords,out:argument,assign:{},selectedInputs:"both",
  realize:(_f,g,n)=>{const h=g.value.source,s=n.value,range={start:h.range.start,end:s.range.end};
   return {source:{...s,first:h.first,range,text:s.input.slice(range.start,range.end)},governor:h,argument:{role:R.Activity,relation:g.value.relation,text:s.text,span:s.range}};}}),
 deriveBinary({id:"action.select-local-activity",left:actionSlots,right:argument,out:actionSlots,
  leftRequires:[is(slot(actionSlots,"standingTimeEligible"),true),is(slot(actionSlots,"selectedActivity"),false)],assign:{...forwardSlots(),selectedActivity:literal(true)},selectedInputs:"both",
  realize:(_f,h,n)=>discharge({action:h.value},n.value,R.Activity).action})
]};
