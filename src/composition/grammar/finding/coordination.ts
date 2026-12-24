import {originalCourseExtentHead} from "../temporal/period-port";
import {deriveBinary,deriveUnary,boundedPort,slot,oneOf,fromLeft,fromRight,literal} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {valenceHead} from "../action/certified-ports";
import {hardBoundaryPort,punctuationPort} from "../program/terminal";
import {sourceRegion} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {clinicalPredicate,predicateLayout,type ClinicalPredicate,type PredicateFacet} from "./index";
import {findingNoun,type Finding} from "./index";
import {stateForm,predication,type Form} from "./finite-state";
import {comparisonThreshold,measuredReading} from "./measurement";
import {governedSuffix,type OvertLicense,type SuffixOperator} from "../coordination/governed-suffix";
import type {ControlMarker} from "../../domain";
import {AdviceRelation,type CanonicalInstructionCondition,type MedicationCondition} from "../../../types";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import type {LeadFacet,Lead,GuardFacet} from "../directive-scope/condition";
type Operation="all"|"any";
export type Term={original:ClinicalPredicate;previous?:Term;join?:Operation};
export interface Subjects {last:Finding;previous?:Subjects}
export interface Clauses {lead:Lead;first:ClinicalPredicate;following?:{op:Operation;rest:Clauses}}
export const markedPostposedCondition=boundedPort<{},HpsgInstructionConditionDaughter>("finding.local-marked-guard",{});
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
export function coordinatedPredicates(lead:Port<LeadFacet,Lead>,out:Port<GuardFacet,HpsgInstructionConditionDaughter>,consequent:Port<{},object>,alternate:Port<{},object>){
 const region=clinicalSourceRegion.withStartsAfter(lead);
 const subject=boundedPort<{plural:boolean},Subjects>("finding.conjoined-subject",{plural:oneOf(false,true)});
 const adding=boundedPort<{},Subjects>("finding.open-conjoined-subject",{});
 function distribute(s:Subjects,form:Form):ClinicalPredicate{
   const leaves:Finding[]=[];for(let rest:Subjects|undefined=s;rest;rest=rest.previous)leaves.push(predication(form,rest.last,false,rest!==s));
   leaves.reverse();const input=s.last.input,range={start:leaves[0].range.start,end:form.source.range.end},text=input.slice(range.start,range.end);
   return {input,range,text,condition:{kind:"all",conditions:leaves.map(n=>n.state!)},
     argument:{operator:"all",operands:leaves.map(n=>n.argument),text,span:range}};
 }
 const introduced=sourceRegion(hardBoundaryPort).withStartsAfter(lead).prefix;
 // A list closes at its actual local domain end or at an independently
 // offered grammatical successor. A comma does not authorize a medication.
 const introducedRecipient=boundedPort<{},undefined>("finding.introduced-consequent",{});
 const closed=clinicalSourceRegion.withEnds(punctuationPort,valenceHead,introducedRecipient,originalCourseExtentHead,alternate).suffix;
 function guard(l:Lead,p:ClinicalPredicate):HpsgInstructionConditionDaughter{return {relation:l.relation,sourceStart:l.range.start,sourceEnd:p.range.end,...(l.restrictive?{restrictive:true as const}:{}),text:p.text,predicate:p.argument,clinicalCondition:p.condition};}
 const clause=boundedPort<{known:boolean;relation:LeadFacet["relation"];restrictive:boolean},{lead:Lead;p:ClinicalPredicate}>("finding.introduced-clinical-clause",{known:predicateLayout.known,relation:oneOf(AdviceRelation.If,AdviceRelation.Unless),restrictive:oneOf(false,true)});
 const clauseItem=boundedPort<OvertLicense,Clauses>("finding.marked-clause-operand",{licensed:oneOf(true)});
 const clauseLink=boundedPort<SuffixOperator,ControlMarker>("finding.marked-clause-conjunction",{requiresOvert:oneOf(true)});
 // Reiteration of IF introduces a second original condition (not an
 // adjective inherited by both nouns). Use the same bounded coordination
 // and Boolean interpretation as ordinary independently qualified terms.
 const clauses=governedSuffix("finding.marked-clause-series",clauseItem,clauseLink,
   (l,c,r)=>({...l,following:{op:c.kind==="and"?"all" as const:"any" as const,rest:r}}),undefined,closed);
 function asGuard(c:Clauses){
   let t:Term={original:c.first};for(let link=c.following;link;link=link.rest.following)t={previous:t,original:link.rest.first,join:link.op};
   return guard(c.lead,proposition({last:t}));
 }
 const append=(prior:{spine:Spine;op:Operation},original:ClinicalPredicate):Spine=>({last:{original,previous:prior.spine.last,join:prior.op}});
 return [
  // Agreement with a coordinated nominal subject differs from coordination
  // of already complete clauses. A second IF, separate signed predicate or
  // measured comparison is not a noun and cannot inherit this state form.
  deriveUnary({id:"finding.subject-nominal",input:findingNoun,out:subject,fromRegion:region.prefix,
    requires:[is(slot(findingNoun,"known"),true)],assign:{plural:literal(false)},selectedInputs:"left",realize:(_f,n)=>({last:n.value})}),
  deriveBinary({id:"finding.subject-conjunction",left:subject,right:connectivePort,out:adding,fromRegion:region.prefix,
    rightRequires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"left",realize:(_f,l)=>l.value}),
  deriveBinary({id:"finding.coordinate-subject",left:adding,right:findingNoun,out:subject,fromRegion:region.prefix,
    rightRequires:[is(slot(findingNoun,"known"),true)],assign:{plural:literal(true)},selectedInputs:"both",realize:(_f,l,n)=>({previous:l.value,last:n.value})}),
  deriveBinary({id:"finding.subject-predicate-agreement",weight:1,left:subject,right:stateForm,out:joined,fromRegion:region.prefix,
    leftRequires:[is(slot(subject,"plural"),true)],rightRequires:[is(slot(stateForm,"plural"),true),is(slot(stateForm,"side"),"after")],
    assign:{known:literal(true),variable:literal(false)},selectedInputs:"both",realize:(_f,s,p)=>({last:{original:distribute(s.value,p.value)}})}),
  deriveBinary({id:"finding.introduced-consequent-head",left:consequent,right:valenceHead,out:introducedRecipient,assign:{},selectedInputs:"none",realize:()=>undefined}),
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
  deriveBinary({id:"directive-scope.condition",left:lead,right:clinicalPredicate,out:clause,assign:{known:fromRight("known"),relation:fromLeft("relation"),restrictive:fromLeft("restrictive")},selectedInputs:"both",realize:(_f,l,c)=>({lead:l.value,p:c.value})}),
  deriveUnary({id:"finding.introduced-group",input:joined,out:rooted,fromRegion:introduced,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"finding.close-connected-predicate",left:lead,right:rooted,out:clause,fromRegion:closed,assign:{known:literal(true),relation:fromLeft("relation"),restrictive:fromLeft("restrictive")},selectedInputs:"both",realize:(_f,l,c)=>({lead:l.value,p:proposition(c.value)})}),
  deriveUnary({id:"finding.governed-predicate",input:clause,out,assign:{known:fromLeft("known"),relation:fromLeft("relation")},selectedInputs:"left",realize:(_f,n)=>guard(n.value.lead,n.value.p)}),
  deriveUnary({id:"finding.independently-introduced-predicate",input:clause,out:clauseItem,
   requires:[is(slot(clause,"known"),true),is(slot(clause,"relation"),AdviceRelation.If),is(slot(clause,"restrictive"),false)],
   assign:{licensed:literal(true)},selectedInputs:"left",realize:(_f,n)=>({lead:n.value.lead,first:n.value.p})}),
  deriveUnary({id:"finding.clause-coordinator",input:connectivePort,out:clauseLink,requires:[isOneOf(slot(connectivePort,"kind"),"and","or")],
   assign:{requiresOvert:literal(true)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  ...clauses.rules,
  deriveUnary({id:"finding.coordinated-conditional-clauses",input:clauses.group,out:markedPostposedCondition,assign:{},selectedInputs:"left",realize:(_f,c)=>asGuard(c.value)}),
  // Fronting additionally needs a genuine local left boundary. Different
  // clause starts can end at the same medication; they may not all look
  // back through that recipient as if each opened its sentence.
  deriveUnary({id:"finding.frontable-conditional-clauses",input:markedPostposedCondition,out,fromRegion:clinicalSourceRegion.prefix,assign:{known:literal(true),relation:literal(AdviceRelation.If)},selectedInputs:"left",realize:(_f,c)=>c.value})
 ];
}
