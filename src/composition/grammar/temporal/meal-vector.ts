import {boundedPort,deriveBinary,deriveUnary,declaredLexical,slot,literal,fromLeft,oneOf} from "../../bounded";
import {is} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionMember,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {EventTiming,type TextRange} from "../../../types";
import {storedToken} from "../../vocabulary";
import type {PositionalQuantity} from "../../../lexer/positional-quantity";
import {mealTimingForRelation} from "../../../hpsg/lexical-classes";
import {positiveMeasuredTerm} from "../program/completion";
import {doseUnitTerm} from "../quantity/unit";
import {genericMealModifier,type MealRelation} from "./events";
type Source={range:TextRange;first:Token;last:Token};
interface Slot {readonly value:number;readonly when:EventTiming;readonly span:TextRange}
interface Vector{readonly source:Source;readonly positions:readonly Slot[];readonly unit?:string;readonly meal?:MealRelation;readonly range:TextRange}
const slotEvents=[EventTiming.Breakfast,EventTiming.Lunch,EventTiming.Dinner,EventTiming["Before Sleep"]] as const;
const vectors=storedToken<Token,PositionalQuantity>("positionalQuantity");
const vector=boundedPort<Record<never,never>,Vector>("meal-vector.original-positions",{},declaredLexical(vectors,{},{
 realize:({match,source:s})=>{const source=s as Source;return {source,range:source.range,unit:match.row.unit,
  positions:match.row.entries.map((e,i)=>({...e,when:slotEvents[i]}))};}},{source:"occurrence"}));
const flag=oneOf(false,true);
const open=boundedPort<{unit:boolean;meal:boolean},Vector>("meal-vector.typed-slots",{unit:flag,meal:flag});
function publish(v:Vector):CompositionProgram{
 const groups=new Map<number,Slot[]>();for(const s of v.positions)if(s.value>0){const g=groups.get(s.value);if(g)g.push(s);else groups.set(s.value,[s]);}
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 for(const [value,slots] of groups){
  const when=slots.map(s=>s.when===EventTiming["Before Sleep"]||!v.meal?s.when:mealTimingForRelation(v.meal,s.when)!);
  const ranges=slots.map(s=>s.span);const dose={value,unit:v.unit};
  const here=members.length;const previous=members[here-1];members.push({key:[v.source.first,value],sourceRange:v.range,synsem:{head:{dose,schedule:{when,sourceRanges:ranges}},valence:{},cont:{clauseKind:"administration"}}});
  if(here)links.push({from:here-1,to:here,kind:"coordination",implicit:true,sourceRange:{start:previous.synsem.head.schedule!.sourceRanges![0].end,end:ranges[0].start}});
 }
 return {key:[v.source.first],members,links};
}
export const certifiedMealVectorGrammar:GrammarFamily={lexicalPorts:[vector],phraseRules:[
 deriveUnary({id:"meal-vector.open",input:vector,out:open,selectedInputs:"left",assign:{unit:literal(false),meal:literal(false)},realize:(_f,v)=>v.value}),
 deriveBinary({id:"meal-vector.explicit-unit",left:open,right:doseUnitTerm,out:open,selectedInputs:"both",leftRequires:[is(slot(open,"unit"),false)],
  assign:{unit:literal(true),meal:fromLeft("meal")},realize:(_f,v,u)=>({...v.value,unit:u.value.unit,range:{start:v.value.range.start,end:u.value.range.end}})}),
 deriveBinary({id:"meal-vector.generic-meal",left:open,right:genericMealModifier,out:open,selectedInputs:"both",leftRequires:[is(slot(open,"meal"),false)],
  assign:{unit:fromLeft("unit"),meal:literal(true)},realize:(_f,v,m)=>({...v.value,meal:m.value.relation,range:{start:v.value.range.start,end:m.value.time.range.end}})}),
 deriveUnary({id:"meal-vector.publish-measured",input:open,out:positiveMeasuredTerm,selectedInputs:"left",assign:{singularImmediate:literal(false),qualified:literal(false),plural:literal(true)},realize:(_f,v)=>publish(v.value)})
]};
