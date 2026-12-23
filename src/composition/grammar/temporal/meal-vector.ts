import {boundedPort,deriveBinary,deriveUnary,functionalTokenSource,functionalSource,mappedLexical,slot,literal,fromLeft,oneOf} from "../../bounded";
import {is} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext} from "../../source-context";
import type {CompositionMember,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {EventTiming,type TextRange} from "../../../types";
import {inferUnitFromContext} from "../../../context";
import {originalScan} from "../action/quantity-source";
import {directDoseUnitAfter} from "../../../hpsg/quantity-lexicon";
import {mealTimingForRelation} from "../../../hpsg/lexical-classes";
import {positiveMeasuredTerm} from "../program/completion";
import {genericMealModifier,type MealRelation} from "./events";
type Source={range:TextRange;first:Token;last:Token};
interface Slot {readonly value:number;readonly when:EventTiming;readonly span:TextRange}
interface Vector{readonly source:Source;readonly positions:readonly Slot[];readonly unit?:string;readonly meal?:MealRelation;readonly range:TextRange}
const slotEvents=[EventTiming.Breakfast,EventTiming.Lunch,EventTiming.Dinner,EventTiming["Before Sleep"]] as const;
// Date membership belongs to the original lexer. Index its ordered spans
// once per source rather than searching all dates for every candidate token.
const dateCoverage=new WeakMap<CompositionSourceContext,Uint8Array>();
function overlapsDate(c:CompositionSourceContext,index:number){
 if(!c.dateSpans.length)return false;
 let covered=dateCoverage.get(c);
 if(!covered){covered=new Uint8Array(c.limit);const dates=c.dateSpans;let j=0;
  for(let i=0;i<c.limit;i++){const t=c.tokens[i];while(j<dates.length&&dates[j].end<=t.sourceStart)j++;
   if(j<dates.length&&dates[j].start<t.sourceEnd)covered[i]=1;}
  dateCoverage.set(c,covered);
 }return !!covered[index];
}
/** This is optional positional notation, not a date, arithmetic range, dose
 * default or a requirement that all positions administer medication. The
 * bounded arity follows from the original compound morphology itself. */
const vectors=functionalTokenSource<Token,{positions:readonly Slot[];unit?:string},CompositionSourceContext>((t,i,c)=>{
 if(!c.options?.enableMealDashSyntax||
    !/^[0-9]+(?:\.[0-9]+)?(?:-[0-9]+(?:\.[0-9]+)?){2,3}$/u.test(t.original)||overlapsDate(c,i))return;
 const positions:Slot[]=[];let start=t.sourceStart,positive=false,position=0;
 for(const part of t.original.split("-")){const value=Number(part);if(!Number.isFinite(value))return;
  const end=start+part.length;positions.push({value,when:slotEvents[position++],span:{start,end}});positive||=value>0;start=end+1;}
 if(positive)return {positions,unit:inferUnitFromContext(c.options.context??undefined)};
});
const units=functionalSource<Token,{unit:string},CompositionSourceContext>((_tokens,i,c)=>{
 const v=directDoseUnitAfter(originalScan(c),i);return v?{end:v.end,row:{unit:v.unit}}:undefined;
});
const vector=boundedPort<Record<never,never>,Vector>("meal-vector.original-positions",{},mappedLexical(vectors,(m,_c,source:Source)=>({facet:{},value:{...m.row,source,range:source.range}})));
export const doseUnitTerm=boundedPort<Record<never,never>,{unit:string;range:TextRange}>("quantity.original-dose-unit",{},
 mappedLexical(units,(m,_c,source:Source)=>({facet:{},value:{unit:m.row.unit,range:source.range}})));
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
export const certifiedMealVectorGrammar:GrammarFamily={lexicalPorts:[vector,doseUnitTerm],phraseRules:[
 deriveUnary({id:"meal-vector.open",input:vector,out:open,assign:{unit:literal(false),meal:literal(false)},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveBinary({id:"meal-vector.explicit-unit",left:open,right:doseUnitTerm,out:open,leftRequires:[is(slot(open,"unit"),false)],
  assign:{unit:literal(true),meal:fromLeft("meal")},selectedInputs:"both",realize:(_f,v,u)=>({...v.value,unit:u.value.unit,range:{start:v.value.range.start,end:u.value.range.end}})}),
 deriveBinary({id:"meal-vector.generic-meal",left:open,right:genericMealModifier,out:open,leftRequires:[is(slot(open,"meal"),false)],
  assign:{unit:fromLeft("unit"),meal:literal(true)},selectedInputs:"both",realize:(_f,v,m)=>({...v.value,meal:m.value.relation,range:{start:v.value.range.start,end:m.value.time.range.end}})}),
 deriveUnary({id:"meal-vector.publish-measured",input:open,out:positiveMeasuredTerm,assign:{},selectedInputs:"left",realize:(_f,v)=>publish(v.value)})
]};
