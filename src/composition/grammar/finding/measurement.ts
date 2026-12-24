import {measurementComparisons,measurementUnitForms,type Measurement} from "../../../comparison-vocabulary";
import {registeredMeasurementNames,type MedicationConditionLexicalFeatures} from "../../../medication-condition";
import {hasStockObservationSyntax} from "../../../advice-locale-adapter";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,literal,lexRead,tokenText,lexicalVocabulary,slot} from "../../bounded";
import {is} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import type {GrammarFamily} from "../../family";
import type {Source} from "../action/terms";
import {unclassifiedWords} from "../nominal/source";
import {magnitude,quantityExtent} from "../quantity/number-ports";
import {clinicalPredicate,findingLayout} from "./index";

interface Var {source:Source;name:string}
interface Threshold {source:Source;value:number;operation:Measurement["operation"];unit?:string}
type SourceFacet={source:object};
const anchor={source:findingLayout.source};
const variable=boundedPort<{},Var>("finding.observation-name",{});
const compared=boundedPort<SourceFacet,Threshold>("finding.observation-comparator-value",anchor);
const limit=boundedPort<SourceFacet,Threshold>("finding.observation-threshold",anchor);
type Row={surface:string;style:"words"|"joined"|"symbols"};
function sourceTable<R extends Row>(rows:readonly R[],locale:string){
 const r:{row:R;surface:string;tokens:string[];mode:"fold-whitespace"|"optional-whitespace"}[]=[];
 for(const row of rows){
   const seen=new Set<string>();
   for(const f of row.style==="joined"?[row.surface,row.surface.replace(/ /g,"")]:[row.surface]){
     const tokens=lexInput(f,{locale}).map(t=>t.lower),key=JSON.stringify(tokens);
     if(tokens.length&&!seen.has(key)){seen.add(key);r.push({row,surface:row.surface,tokens,mode:row.style==="joined"?"optional-whitespace":"fold-whitespace"});}
   }
 }
 return lexicalVocabulary<typeof r[number],Token>(r,x=>x.tokens,tokenText<Token>("lower"));
}
const spelling=literalSpelling({text:["surface"],mode:{field:["mode"]},caseFold:true});
/** A clinical comparison selects its own original variable, operator, and
 * scalar; a separate prescription is never an admissible variable or unit.
 * The generic guard consumes the resulting proposition unchanged. */
export function measuredPredicates(features:MedicationConditionLexicalFeatures,locale:string):GrammarFamily {
 if(!hasStockObservationSyntax(features))return {lexicalPorts:[],phraseRules:[]};
 const names=sourceTable([...registeredMeasurementNames(features)].map(([surface,name])=>({surface,name,style:"words" as const})),locale);
 const n=boundedPort<{},Var>("finding.named-observation",{},declaredLexical<typeof names,{},Source,Var>(names,{},
  {realize:({source,match})=>({source,name:match.row.row.name})},{source:"occurrence",spelling}));
 const ops=sourceTable(measurementComparisons,locale);
 type Op={source:Source;operation:Measurement["operation"]};
 const cmp=boundedPort<SourceFacet,Op>("finding.clinical-comparator",anchor,declaredLexical<typeof ops,SourceFacet,Source,Op>(ops,{source:lexRead("source")},
   {realize:({match,source})=>({source,operation:match.row.row.operation})},{source:"occurrence",spelling}));
 const units=sourceTable(measurementUnitForms,locale);
 const unit=boundedPort<{},Source>("finding.observed-unit",{},declaredLexical(units,{},lexRead("source"),{source:"occurrence",spelling}));
 const cop=sourceTable(["is","are"].map(surface=>({surface,style:"words" as const})),locale);
 const copula=boundedPort<{},Source>("finding.observation-copula",{},declaredLexical(cop,{},lexRead("source"),{source:"occurrence",spelling}));
 const subject=boundedPort<{},Var>("finding.observation-subject",{});
 return {lexicalPorts:[n,cmp,unit,copula],phraseRules:[
   deriveUnary({id:"finding.registered-observation-name",input:n,out:variable,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveUnary({id:"finding.authored-observation-name",input:unclassifiedWords,out:variable,assign:{},selectedInputs:"left",
    realize:(_f,a)=>({source:a.value,name:a.value.text.toLowerCase().trim().replace(/\s+/gu," ")})}),
   deriveUnary({id:"finding.observation-subject",input:variable,out:subject,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-subject-copula",left:variable,right:copula,out:subject,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-threshold-value",left:cmp,right:magnitude,out:compared,rightRequires:[is(slot(magnitude,"precision"),"point")],
    assign:{source:fromLeft("source")},selectedInputs:"both",realize:(_f,c,a)=>({source:quantityExtent(c.value.source,a.value.source.last,"finding.threshold"),operation:c.value.operation,value:a.value.value!})}),
   deriveUnary({id:"finding.unitless-observation-threshold",input:compared,out:limit,assign:{source:fromLeft("source")},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-unit",left:compared,right:unit,out:limit,assign:{source:fromLeft("source")},selectedInputs:"both",
    realize:(_f,a,u)=>({...a.value,source:quantityExtent(a.value.source,u.value.last,"finding.observation-unit"),unit:u.value.text})}),
   deriveBinary({id:"finding.measured-proposition",left:subject,right:limit,out:clinicalPredicate,assign:{source:fromRight("source"),known:literal(true)},selectedInputs:"both",
    realize:(_f,n,b)=>{const {name,source}=n.value,{value,unit,operation}=b.value,s=quantityExtent(source,b.value.source.last,"finding.comparison");
      const condition:Measurement={kind:"measurement",name,operation,value,...(unit?{unit}:{}),text:s.text};
      return {condition,text:s.text,range:s.range,argument:{role:AdviceArgumentRole.Condition,text:s.text,span:s.range,measurement:condition}};
    }})
 ]};
}
