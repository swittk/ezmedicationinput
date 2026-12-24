import {originalCopula} from "../nominal/copula";
import {measurementComparisonSuffix} from "../../../measurement-wording";
import {measurementComparisons,measurementUnitForms,type Measurement} from "../../../comparison-vocabulary";
import {registeredMeasurementNames,type MedicationConditionLexicalFeatures} from "../../../medication-condition";
import {hasStockObservationSyntax} from "../../../advice-locale-adapter";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,literal,lexRead,tokenText,lexicalVocabulary,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import type {GrammarFamily} from "../../family";
import type {Source} from "../action/terms";
import {unclassifiedWords} from "../nominal/source";
import {magnitude,quantityExtent} from "../quantity/number-ports";
import {type Finding,type FindingFacet,clinicalPredicate,findingLayout,type ClinicalPredicate} from "./index";

interface Var {source:Source;name:string}
export interface Threshold {source:Source;value:number;operation:Measurement["operation"];unit?:string}
type SourceFacet={source:object};
const anchor={source:findingLayout.source};
const variable=boundedPort<{},Var>("finding.observation-name",{});
const compared=boundedPort<SourceFacet,Threshold>("finding.observation-comparator-value",anchor);
export const comparisonThreshold=boundedPort<SourceFacet,Threshold>("finding.observation-threshold",anchor);
type Row={surface:string;style:"words"|"joined"|"symbols"};
function sourceTable<R extends Row>(rows:readonly R[],locale:string){
 const r:{row:R;surface:string;tokens:string[];mode:"fold-whitespace"|"optional-whitespace"}[]=[];
 for(const row of rows){
   const seen=new Set<string>();
   for(const f of row.style==="joined"?[row.surface,row.surface.replace(/ /g,"")]:[row.surface]){
     const tokens=lexVocabulary(f,{locale}).map(t=>t.lower),key=JSON.stringify(tokens);
     if(tokens.length&&!seen.has(key)){seen.add(key);r.push({row,surface:row.surface,tokens,mode:row.style==="joined"?"optional-whitespace":"fold-whitespace"});}
   }
 }
 return lexicalVocabulary<typeof r[number],Token>(r,x=>x.tokens,tokenText<Token>("lower"));
}
const spelling=literalSpelling({text:["surface"],mode:{field:["mode"]},caseFold:true});
/** A clinical comparison selects its own original variable, operator, and
 * scalar; a separate prescription is never an admissible variable or unit.
 * The generic guard consumes the resulting proposition unchanged. */
export function measuredReading(name:string,first:Source,threshold:Threshold):ClinicalPredicate{
 const {value,unit,operation}=threshold,s=quantityExtent(first,threshold.source.last,"finding.comparison");
 const condition:Measurement={kind:"measurement",name,operation,value,...(unit?{unit}:{}),text:s.text};
 return {condition,input:s.input,text:s.text,range:s.range,argument:{role:AdviceArgumentRole.Condition,text:s.text,normalized:name+measurementComparisonSuffix(condition),span:s.range,measurement:condition}};
}
export function measuredPredicates(features:MedicationConditionLexicalFeatures,locale:string,originalFinding:Port<FindingFacet&{finite:boolean},Finding>):GrammarFamily {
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
   deriveUnary({id:"nominal.original-copula",input:copula,out:originalCopula,assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
   deriveUnary({id:"finding.registered-observation-name",input:n,out:variable,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   // A finding name can be the authored variable of an actual numerical
   // comparison (e.g. fever above 38 degrees). It is not a measurement until
   // an original comparator and number are selected; never infer a unit.
   deriveUnary({id:"finding.observed-state-variable",input:originalFinding,out:variable,requires:[is(slot(originalFinding,"known"),true),is(slot(originalFinding,"finite"),false)],assign:{},selectedInputs:"left",
    realize:(_f,n)=>({source:n.value.origin,name:n.value.origin.text.toLowerCase()})}),
   deriveUnary({id:"finding.authored-observation-name",input:unclassifiedWords,out:variable,assign:{},selectedInputs:"left",
    realize:(_f,a)=>({source:a.value,name:a.value.text.toLowerCase().trim().replace(/\s+/gu," ")})}),
   deriveUnary({id:"finding.observation-subject",input:variable,out:subject,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-subject-copula",left:variable,right:originalCopula,out:subject,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-threshold-value",left:cmp,right:magnitude,out:compared,rightRequires:[is(slot(magnitude,"precision"),"point")],
    assign:{source:fromLeft("source")},selectedInputs:"both",realize:(_f,c,a)=>({source:quantityExtent(c.value.source,a.value.source.last,"finding.threshold"),operation:c.value.operation,value:a.value.value!})}),
   deriveUnary({id:"finding.unitless-observation-threshold",input:compared,out:comparisonThreshold,assign:{source:fromLeft("source")},selectedInputs:"left",realize:(_f,a)=>a.value}),
   deriveBinary({id:"finding.observation-unit",left:compared,right:unit,out:comparisonThreshold,assign:{source:fromLeft("source")},selectedInputs:"both",
    realize:(_f,a,u)=>({...a.value,source:quantityExtent(a.value.source,u.value.last,"finding.observation-unit"),unit:u.value.text})}),
   deriveBinary({id:"finding.measured-proposition",left:subject,right:comparisonThreshold,out:clinicalPredicate,assign:{known:literal(true),variable:literal(true)},selectedInputs:"both",
    realize:(_f,n,b)=>measuredReading(n.value.name,n.value.source,b.value)})
 ]};
}
