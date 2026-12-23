import type { CompositionMember, CompositionProgram, ControlMarker } from "../../domain";
import type { CanonicalChoice } from "../../../canonical/course";
import type { HpsgUtteranceLink } from "../../../hpsg/utterance-model";
import type { IndependentLeft } from "../program/term";
import { appendGroup } from "../program/sequence";
export type Expr = CompositionProgram | {readonly left:Expr;readonly marker:ControlMarker;readonly right:CompositionProgram};
export interface Local { readonly prefix?:IndependentLeft; readonly expr:Expr }
interface Path {readonly groupId:string;readonly branchId:string;readonly outer?:Path}
function withChoice(old:CanonicalChoice|undefined,path:Path):CanonicalChoice {
  let next=old;
  for(let p:Path|undefined=path;p;p=p.outer)next={groupId:p.groupId,branchId:p.branchId,...(next?{nested:next}:{})};
  return next!;
}
export function materialize({expr,prefix}:Local):CompositionProgram {
  const members:CompositionMember[]=[],links:HpsgUtteranceLink[]=[];
  type Job={expr:Expr;path?:Path}|{edge:ControlMarker};
  const stack:Job[]=[{expr}];
  while(stack.length){
    const job=stack.pop()!;
    if("edge" in job){const e=job.edge;links.push({from:members.length-1,to:members.length,kind:e.kind==="or"?"alternative":e.kind==="and"?"coordination":"independent",sourceRange:e.sourceRange,...(e.kind==="boundary"?{implicit:true}:{})});continue;}
    const {expr:node,path}=job;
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
      while("left" in left && left.marker.kind==="or"){chain.push(left);left=left.left;}
      const range=chain[chain.length-1].marker.sourceRange, groupId="action-choice-"+range.start+"-"+range.end;
      for(let i=0;i<chain.length;i++){const n=chain[i];stack.push({expr:n.right,path:{groupId,branchId:"branch-"+(chain.length-i+1),outer:path}},{edge:n.marker});}
      stack.push({expr:left,path:{groupId,branchId:"branch-1",outer:path}});
    }
  }
  const local={key:[expr],members,links};
  return prefix?appendGroup(prefix.program,local,{kind:"independent",implicit:true,sourceRange:prefix.marker.sourceRange},prefix.marker.key):local;
}
