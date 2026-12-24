import type {Port,RegisteredRule} from "../kernel";
import {pairedRelations} from "./paired-rule";
type P=Port<any,any>;
/** Reuse precisely the installed deductions which can establish an original
 * exterior incidence. No word tables, region-generated inputs, nullable
 * productions or unrestricted recursive search are a source boundary. */
export function originalEndDeductions(rules:readonly RegisteredRule[],ends:Set<P>,lexical:ReadonlySet<P>){
 const by=new Map<P,RegisteredRule[]>(),part=new Set<RegisteredRule>(),done=new Set<P>(),stack=new Set<P>();
 for(const r of rules){let v=by.get(r.out);if(!v)by.set(r.out,v=[]);v.push(r);}
 function visit(p:P){if(done.has(p))return;if(stack.has(p))throw TypeError("Cyclic exterior demand at "+p.id);stack.add(p);
  const ps=by.get(p)??[];for(const r of ps){// A purely lexical protected span is already indexed before original
   // deductions start. It can exclude a crossing; it cannot conjure an
   // endpoint, require a second scan or depend on a derived scope.
   const dependentScope=r.scopes?.some(s=>!lexical.has(s)||by.has(s));
   if(r.fromRegion||r.fromBoundary||r.atStart||r.atEnd||dependentScope||pairedRelations.has(r))throw TypeError("Exterior demand depends on an enclosing region at "+r.id);
   part.add(r);if(r.kind==="binary"){visit(r.left);visit(r.right);}else{visit(r.input);if(r.kind==="observe")visit(r.evidence);}}
  stack.delete(p);done.add(p);
 }
 for(const p of ends){
   if(!lexical.has(p)&&!by.has(p))throw TypeError("Exterior demand has no original derivation: "+p.id);
   visit(p); // Including every derived arm of a mixed original port.
 }
 // A necessary, not sufficient, reachability test. No lexical spelling,
 // active feature or geometry is duplicated here. A port can legitimately
 // have lexical AND derived sources, and every binary needs both operands.
 function possible(seeded:ReadonlySet<P>){
  const memo=new Map<P,boolean>();function sourced(p:P):boolean{if(lexical.has(p)&&seeded.has(p))return true;
   if(memo.has(p))return memo.get(p)!;const hit=(by.get(p)??[]).some(r=>r.kind==="binary"?sourced(r.left)&&sourced(r.right):
    sourced(r.input)&&(r.kind!=="observe"||sourced(r.evidence)));memo.set(p,hit);return hit;}
  // Physical entries were already offered before the chart. Only an
  // actual reachable *derived* reading needs a preliminary deduction phase.
  for(const p of ends)if((by.get(p)??[]).some(r=>r.kind==="binary"?sourced(r.left)&&sourced(r.right):
   sourced(r.input)&&(r.kind!=="observe"||sourced(r.evidence))))return true;
  return false;
 }
 return {part,ports:new Set([...part].map(r=>r.out)),possible};
}
