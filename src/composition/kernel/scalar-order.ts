import {finiteRational,combineRational,rationalOrder,type Rational} from "./exact-finite";
import type {Layout,Domain} from "../shape";
/** No grammar or clinical code can read an original numeric payload through
 * this interface. Comparisons are immutable finite arithmetic circuits, never
 * comparisons of an expression tree supplied by the input or the chart. */
export type ScalarExpression=string | number | {readonly op:"add"|"multiply"|"divide";readonly left:ScalarExpression;readonly right:ScalarExpression};
type Facet=Record<string,unknown>;
type Read=(v:Facet)=>Rational|undefined;
const values=new WeakMap<object,number>(),rationals=new WeakMap<object,Rational>();
export function registerOriginalNumber(atom:object,value:number){values.set(atom,value);}
function refs(layout:Layout,s:ScalarExpression,domains:Set<Domain>,visiting=new Set<object>()):{read:Read;steps:number}{
 if(typeof s==="string"){
   const d=layout[s];if(d?.kind!=="scalar"||d.type!=="number")throw TypeError("Ordered arithmetic requires a registered numeric slot: "+s);
   domains.add(d);return {steps:1,read:f=>{const id=f[s];if(!id||typeof id!=="object")return;
    const v=values.get(id);if(v===undefined)return;let q=rationals.get(id);if(!q){q=finiteRational(v);if(q)rationals.set(id,q);}return q;}};
 }
 if(typeof s==="number"){const v=finiteRational(s);if(!v)throw TypeError("Nonfinite or inexact integral arithmetic literal");return {read:()=>v,steps:1};}
 if(!s||visiting.has(s))throw TypeError("Cyclic or missing scalar arithmetic phrase");
 visiting.add(s);const a=refs(layout,s.left,domains,visiting),b=refs(layout,s.right,domains,visiting);visiting.delete(s);
 const op=s.op;if(op!=="add"&&op!=="multiply"&&op!=="divide")throw TypeError("Unsupported scalar operation");
 return {steps:1+a.steps+b.steps,read:f=>{const l=a.read(f),r=b.read(f);if(!l||!r)return;
   return combineRational(op,l,r);}};
}
/** Bounds are independent of input width for a fixed declaration: each
 * authentic finite JS input contributes at most 325 decimal places. Exact
 * products/sums have a size bound derived from the finite expression, not
 * the number of tokens in the prescription. */
export function orderedTest(l:Layout,lower:ScalarExpression,r:Layout,upper:ScalarExpression,strict=false){
 const domains=new Set<Domain>(),a=refs(l,lower,domains),b=refs(r,upper,domains);
 if(domains.size!==1)throw TypeError("Arithmetic guards require a shared authenticated numeric domain");
 if(typeof lower==="string"&&typeof upper==="string")return Object.freeze({steps:3,accept:(left:Facet,right:Facet)=>{
   const l=values.get(left[lower] as object),r=values.get(right[upper] as object);
   return l!==undefined&&r!==undefined&&(strict?l<r:l<=r);}});
 return Object.freeze({steps:a.steps+b.steps+1,accept:(left:Facet,right:Facet)=>{const x=a.read(left),y=b.read(right);
  return !!x&&!!y&&(strict?rationalOrder(x,y)<0:rationalOrder(x,y)<=0);}});
}
