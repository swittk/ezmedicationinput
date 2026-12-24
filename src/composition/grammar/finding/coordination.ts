import {deriveBinary,deriveUnary,boundedPort,slot,fromLeft,fromRight,literal} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {lexicalMeasuredHead} from "../action/certified-ports";
import {hardBoundaryPort,punctuationPort} from "../program/terminal";
import {sourceRegion} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {clinicalPredicate,predicateLayout,type ClinicalPredicate,type PredicateFacet} from "./index";
import {finiteModalHead} from "../directive-scope/possibility";
import {comparisonThreshold,measuredReading} from "./measurement";
import {type CanonicalInstructionCondition,type MedicationCondition} from "../../../types";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import type {LeadFacet,Lead,GuardFacet} from "../directive-scope/condition";
type Operation="all"|"any";
export type Term={original:ClinicalPredicate;previous?:Term;join?:Operation};
type Spine={last:Term};
type Facets=PredicateFacet;
const layout=predicateLayout;
const operand=boundedPort<Facets,ClinicalPredicate>("finding.predicate-operand",layout);
const chain=boundedPort<Facets,Spine>("finding.introduced-proposition",layout);
const joined=boundedPort<Facets,Spine>("finding.joined-predicate",layout);
const rooted=boundedPort<{},Spine>("finding.introduced-group",{});
const open=boundedPort<Facets,{spine:Spine;op:Operation}>("finding.open-predicate-coordination",layout);
const carry={known:fromLeft("known"),variable:fromLeft("variable")};
function proposition({last}:Spine):ClinicalPredicate{
 if(!last.previous)return last.original;
 const reverse:Term[]=[];for(let cur:Term|undefined=last;cur;cur=cur.previous)reverse.push(cur);
 // Explicit conjunction binds inside disjunction. Lists are materialized once,
 // only after the original connected reading has been selected.
 const disj:MedicationCondition[]=[],disjGraph:CanonicalInstructionCondition[]=[];
 let conj:MedicationCondition[]=[],conjGraph:CanonicalInstructionCondition[]=[],groupStart=0,groupEnd=0;
 function close(){
  if(conj.length===1){disj.push(conj[0]);disjGraph.push(conjGraph[0]);}
  else{disj.push({kind:"all",conditions:conj});disjGraph.push({operator:"all",operands:conjGraph,text:last.original.input.slice(groupStart,groupEnd),span:{start:groupStart,end:groupEnd}});}
  conj=[];conjGraph=[];
 }
 for(let i=reverse.length-1;i>=0;i--){const t=reverse[i];if(t.join==="any")close();if(!conj.length)groupStart=t.original.range.start;groupEnd=t.original.range.end;conj.push(t.original.condition!);conjGraph.push(t.original.argument);}
 close();const start=reverse[reverse.length-1].original.range.start,end=last.original.range.end,text=last.original.input.slice(start,end);
 return {input:last.original.input,range:{start,end},text,condition:disj.length===1?disj[0]:{kind:"any",conditions:disj},
  argument:disjGraph.length===1?disjGraph[0]:{operator:"any",operands:disjGraph,text,span:{start,end}}};
}
/** A marked IF/Unless opens one local scope. The certified source-origin
 * bounds its spine. Only the actual immediate preceding observation can
 * donate its variable/unit to an otherwise complete headless comparison. */
export function coordinatedPredicates(lead:Port<LeadFacet,Lead>,out:Port<GuardFacet,HpsgInstructionConditionDaughter>,consequent:Port<{},object>){
 const region=clinicalSourceRegion.withStartsAfter(lead);
 const introduced=sourceRegion(hardBoundaryPort).withStartsAfter(lead).prefix;
 // A list closes at its actual local domain end or at an independently
 // offered grammatical successor. A comma does not authorize a medication.
 const introducedRecipient=boundedPort<{},undefined>("finding.introduced-consequent",{});
 const closed=clinicalSourceRegion.withEnds(punctuationPort,lexicalMeasuredHead,finiteModalHead,introducedRecipient).suffix;
 function guard(l:Lead,p:ClinicalPredicate):HpsgInstructionConditionDaughter{return {relation:l.relation,sourceStart:l.range.start,sourceEnd:p.range.end,...(l.restrictive?{restrictive:true as const}:{}),text:p.text,predicate:p.argument,clinicalCondition:p.condition};}
 const append=(prior:{spine:Spine;op:Operation},original:ClinicalPredicate):Spine=>({last:{original,previous:prior.spine.last,join:prior.op}});
 return [
  deriveBinary({id:"finding.introduced-consequent-head",left:consequent,right:lexicalMeasuredHead,out:introducedRecipient,assign:{},selectedInputs:"none",realize:()=>undefined}),
  deriveUnary({id:"finding.predicate-operand",input:clinicalPredicate,out:operand,assign:carry,selectedInputs:"left",realize:(_f,r)=>r.value}),
  deriveUnary({id:"finding.first-predicate",input:operand,out:chain,assign:carry,selectedInputs:"left",realize:(_f,r)=>({last:{original:r.value}})}),
  deriveBinary({id:"finding.predicate-coordinator",left:chain,right:connectivePort,out:open,fromRegion:region.prefix,
   leftRequires:[is(slot(chain,"known"),true)],rightRequires:[isOneOf(slot(connectivePort,"kind"),"or","and")],
   assign:carry,selectedInputs:"both",realize:(_f,l,r)=>({spine:l.value,op:r.value.kind==="and"?"all" as const:"any" as const})}),
  deriveBinary({id:"finding.coordinate-proposition",left:open,right:operand,out:joined,fromRegion:region.through,
   rightRequires:[is(slot(operand,"known"),true)],assign:{...carry,variable:fromRight("variable")},selectedInputs:"both",realize:(_f,l,r)=>append(l.value,r.value)}),
  deriveBinary({id:"finding.share-measurement-head",left:open,right:comparisonThreshold,out:joined,fromRegion:region.through,
   leftRequires:[is(slot(open,"variable"),true)],assign:carry,selectedInputs:"both",realize:(_f,l,r)=>{
      const original=l.value.spine.last.original.condition as Extract<MedicationCondition,{kind:"measurement"}>,t=r.value;
      return append(l.value,measuredReading(original.name,t.source,{...t,unit:t.unit??original.unit}));
   }}),
  deriveUnary({id:"finding.continue-predicate-coordination",input:joined,out:chain,assign:carry,selectedInputs:"left",realize:(_f,g)=>g.value}),
  // Original lexer-delimited predicate can be an operand, but not a donor
  // of the last measured variable inside it to unrelated exterior syntax.
  deriveUnary({id:"finding.enclosed-predicate",input:joined,out:operand,fromRegion:region.exact,assign:{...carry,variable:literal(false)},selectedInputs:"left",realize:(_f,g)=>proposition(g.value)}),
  deriveBinary({id:"directive-scope.condition",left:lead,right:clinicalPredicate,out,assign:{known:fromRight("known"),relation:fromLeft("relation")},selectedInputs:"both",realize:(_f,l,c)=>guard(l.value,c.value)}),
  deriveUnary({id:"finding.introduced-group",input:joined,out:rooted,fromRegion:introduced,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"finding.close-connected-predicate",left:lead,right:rooted,out,fromRegion:closed,assign:{known:literal(true),relation:fromLeft("relation")},selectedInputs:"both",realize:(_f,l,c)=>guard(l.value,proposition(c.value))})
 ];
}
