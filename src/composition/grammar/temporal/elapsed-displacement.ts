import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexicalVocabulary,slot,tokenText} from "../../bounded";
import {is} from "../../kernel";
import type {Token} from "../../../parser-state";
import {EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES,EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES} from "../../../hpsg/lexical-classes";
import {fixedIntervalMinutes} from "../../../timing-period";
import {originalDuration} from "./period-port";
import type {Source} from "../action/terms";
import type {TimeValue} from "./values";

type Elapsed=NonNullable<TimeValue["magnitude"]>;
type Comparison=NonNullable<Elapsed["comparator"]>;
type Limit={parts:string[];comparator:Comparison};
// A qualifier selects an original physical magnitude; it is never itself a
// dosage cap, course duration, or clock. Direction belongs to the event.
const qualifiers:Limit[]=[...EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES.map(parts=>({parts,comparator:"<=" as const})),
 ...EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES.map(parts=>({parts,comparator:">=" as const}))];
const vocabulary=lexicalVocabulary<Limit,Token>(qualifiers,r=>r.parts,tokenText<Token>("canonical","lower"));
export const offsetQualifier=boundedPort<{}, {source:Source;comparator:Comparison}>("event.offset-qualifier",{},declaredLexical<typeof vocabulary,{},Source,{source:Source;comparator:Comparison}>(vocabulary,{},
 {realize:({match,source})=>({source,comparator:match.row.comparator})},{source:"occurrence"}));
export const offsetMeasure=boundedPort<{},TimeValue>("event.offset-measure",{});
const elapsed=is(slot(originalDuration,"basis"),"elapsed");
export const offsetMeasureRules=[
 deriveUnary({id:"event.elapsed-magnitude",input:originalDuration,out:offsetMeasure,requires:[elapsed],assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"event.compared-magnitude",left:offsetQualifier,right:originalDuration,out:offsetMeasure,
  rightRequires:[elapsed,is(slot(originalDuration,"precision"),"point")],assign:{},selectedInputs:"both",realize:(_f,q,t)=>{
   const a=q.value.source,m=t.value.magnitude!,b=m.source,range={start:a.range.start,end:b.range.end};
   const source={...a,last:b.last,range,text:a.input.slice(range.start,range.end)};
   return {...t.value,lexicalSource:source,range,magnitude:{...m,source,comparator:q.value.comparator},origins:[a.first,...t.value.origins]};
 }})
];
export function elapsedDisplacement(m:Elapsed){
 // A source-local immediacy modifier states zero displacement, not a
 // zero-duration recurring interval. The positive-only period utility keeps its contract.
 const low=m.value===0?0:fixedIntervalMinutes(m.value,m.unit)!;
 if(m.high!==undefined)return {offsetMin:low,offsetMax:fixedIntervalMinutes(m.high,m.unit)!};
 return m.comparator==="<="?{offsetMax:low}:m.comparator===">="?{offsetMin:low}:{offset:low};
}
export function displacementQuantity(m:Elapsed){
 return m.high===undefined?{value:m.value,unit:m.unit,...(m.comparator?{comparator:m.comparator}:{})}:{range:{low:m.value,high:m.high},unit:m.unit};
}
