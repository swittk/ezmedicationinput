import {medicationConditionLexicon as terms} from "./hpsg/lexical-classes.json";
import type {MedicationCondition} from "./types";
export type Measurement=Extract<MedicationCondition,{kind:"measurement"}>;
const literal=(s:string)=>s.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
type Operator=Exclude<Measurement["operation"],"ne">;
type Style="symbols"|"words"|"joined";
export type ComparisonForm={surface:string;style:Style;operation:Operator};
export const measurementComparisons:ComparisonForm[]=[],measurementUnitForms:{surface:string;style:Style}[]=[];
const styles=["symbols","words","joined"] as const;
const expression=(s:string,style:Style)=>literal(s).replace(/ +/g,style==="joined"?"\\s*":"\\s+");
const operatorParts:string[]=[],byOperation=new Map<Operator,string[]>();
for(const group of terms.comparisonForms){
 const op=group.operation as Operator,list:string[]=[];
 for(const style of styles)for(const surface of group[style]){
   measurementComparisons.push({surface,style,operation:op});
   const body=expression(surface,style);list.push(body);
   operatorParts.push(style==="words"?"\\b(?:"+body+")\\b":body);
 }
 byOperation.set(op,list);
}
// Long operators must be offered before their shorter lexical prefixes.
const alternation=(parts:string[])=>parts.sort((a,b)=>b.length-a.length).join("|");
export const measurementOperatorPattern="(?:"+alternation(operatorParts)+")";
export const measurementOperatorMeanings=[...byOperation].filter((v):v is [Exclude<Operator,"eq">,string[]]=>v[0]!=="eq")
 .map(([operation,parts])=>({operation,pattern:new RegExp("^(?:"+alternation(parts)+")$","iu")}));
for(const style of ["symbols","joined"] as const)for(const surface of terms.observedUnitForms[style])measurementUnitForms.push({surface,style});
export const measurementUnitPattern="(?:("+alternation(terms.observedUnitForms.symbols.map(literal))+")|"+alternation(terms.observedUnitForms.joined.map(s=>expression(s,"joined")))+")";
