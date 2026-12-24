import type { CompositionMember, CompositionProgram, ControlMarker } from "../../domain";
import {directlyReferencedCivilStep} from "../temporal/step-meaning";
import {resolvePreviousPosition} from "../temporal/position-reference";
import {withClinicalPredicate} from "../directive-scope/eligibility";
import {AdviceRelation} from "../../../types";
import {disjunctiveLink} from "../program/serial-list";
import type { CanonicalChoice } from "../../../canonical/course";
import type { HpsgUtteranceLink } from "../../../hpsg/utterance-model";
export type Expr = CompositionProgram | {readonly sealed:Expr} | {readonly left:Expr;readonly marker:ControlMarker;readonly right:Expr};
export interface Local { readonly expr:Expr; readonly unitDonor?:CompositionMember; readonly frontedGuard?:CompositionMember["frontedMedicationGuard"] }
/** A new finite head starts a new local scope. An actual dose noun, however,
 * can be another argument of the already governed medication verb. Retain
 * precisely its original preposed IF/UNLESS; a postposed condition, hard
 * boundary, separately headed prescription or closed group cannot donate.
 * The operation inspects only the selected right operand; no chart requery or
 * traversal of previous doses, even for a long connected list. */
export function localOperand(p:CompositionProgram):Local {
 return {expr:p,frontedGuard:p.members.length===1?p.members[0].frontedMedicationGuard:undefined};
}
export function coordinateOperands(left:Local,marker:ControlMarker,right:Local):Local {
 let expr=right.expr,guard=right.frontedGuard;
 // The actual selected left option can supply positions to its explicitly
 // anaphoric right peer, but never the dose, duration or eligibility. A
 // list of rival left courses is not a singular antecedent.
 if(marker.kind==="or"&&"members" in left.expr&&left.expr.members.length===1&&"members" in expr&&expr.members.length===1&&expr.members[0].referencedPosition){
  const supplied=resolvePreviousPosition(left.expr.members[0],expr.members[0],"alternative");
  if(supplied)expr={...expr,members:[supplied]};
 }
 if(left.frontedGuard && (marker.kind==="and"||marker.kind==="or"||marker.listDelimiter) &&
    "members" in expr && expr.members.length===1 && expr.members[0].administration?.nominal){
  const g=left.frontedGuard,p=g.clinicalCondition!,range={start:g.sourceStart,end:g.sourceEnd};
  const m=withClinicalPredicate(expr.members[0],g.relation===AdviceRelation.Unless?{kind:"not",condition:p}:p,range);
  expr={...expr,members:[m]};guard=g;
 }
 const sequential=marker.kind==="and"&&"members" in left.expr&&"members" in expr?directlyReferencedCivilStep(left.expr,expr,marker):undefined;
 return {expr:sequential??{left:left.expr,marker,right:expr},unitDonor:right.unitDonor,frontedGuard:guard};
}
interface Path {readonly groupId:string;readonly branchId:string;readonly outer?:Path}
function withChoice(old:CanonicalChoice|undefined,path:Path):CanonicalChoice {
  let next=old;
  for(let p:Path|undefined=path;p;p=p.outer)next={groupId:p.groupId,branchId:p.branchId,...(next?{nested:next}:{})};
  return next!;
}
export function materialize({expr}:Local):CompositionProgram {
  const members:CompositionMember[]=[],links:HpsgUtteranceLink[]=[];
  type Job={expr:Expr;path?:Path}|{edge:ControlMarker};
  const stack:Job[]=[{expr}];
  while(stack.length){
    const job=stack.pop()!;
    if("edge" in job){const e=job.edge;links.push({from:members.length-1,to:members.length,kind:e.kind==="or"?"alternative":e.kind==="and"?"coordination":"independent",sourceRange:e.sourceRange,...(e.kind==="boundary"||e.implicit?{implicit:true}:{})});continue;}
    const {expr:node,path}=job;
    if("sealed" in node){stack.push({expr:node.sealed,path});continue;}
    if(!("left" in node)) {
      const offset=members.length;
      for(const m of node.members)members.push(path?{...m,choice:withChoice(m.choice,path)}:m);
      for(const edge of node.links)links.push({...edge,from:offset+edge.from,to:offset+edge.to,
        ...(edge.cadenceDonor===undefined?{}:{cadenceDonor:edge.cadenceDonor+offset})});
    } else if(node.marker.kind!=="or"){
      stack.push({expr:node.right,path},{edge:node.marker},{expr:node.left,path});
    } else {
      // Homogeneous OR chains denote one finite group, not nested binary
      // groups. A different operator or a sealed daughter is a true boundary.
      const chain:Extract<Expr,{left:Expr}>[]=[];let left:Expr=node;
      while("left" in left && disjunctiveLink(left.marker,node.marker)){chain.push(left);left=left.left;}
      let governor=node.marker;for(const edge of chain)if(edge.marker.kind==="or")governor=edge.marker;
      const range=governor.sourceRange, groupId="action-choice-"+range.start+"-"+range.end;
      for(let i=0;i<chain.length;i++){const n=chain[i];stack.push({expr:n.right,path:{groupId,branchId:"branch-"+(chain.length-i+1),outer:path}},{edge:n.marker.kind==="or"?n.marker:{...n.marker,kind:"or"}});}
      stack.push({expr:left,path:{groupId,branchId:"branch-1",outer:path}});
    }
  }
  return {key:[expr],members,links};
}
