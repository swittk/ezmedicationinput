/** Immutable arithmetic proof DAG. Very large *finite* coefficients are
 * not rounded to an invented maximum and never become an unbounded variable.
 * No runtime BigInt/platform upgrade or expansion of exponential digit lists. */
export type Capacity=number|{readonly ref:number};
type Operation="+"|"*"|"min"|"max";
export interface BoundExpression {readonly op:Operation;readonly a:Capacity;readonly b:Capacity}
export function capacities(){
 const expressions:BoundExpression[]=[],intern=new Map<string,{readonly ref:number}>();
 const show=(v:Capacity)=>typeof v==="number"?String(v):"finite#"+v.ref;
 function combine(op:Operation,a:Capacity,b:Capacity):Capacity{
   if(typeof a==="number"&&typeof b==="number"){
     if(op==="min")return Math.min(a,b);if(op==="max")return Math.max(a,b);
     const n=op==="+"?a+b:a*b;if(Number.isSafeInteger(n))return n;
   }
   if(op==="*"&&(a===0||b===0))return 0;
   if(op==="*"&&a===1||op==="+"&&a===0)return b;if(op==="*"&&b===1||op==="+"&&b===0)return a;
   if(op==="min"||op==="max"){
     if(a===b)return a;if(typeof a==="number")return op==="min"?a:b;if(typeof b==="number")return op==="min"?b:a;
   }
   const key=op+":"+show(a)+":"+show(b);let r=intern.get(key);if(!r){r=Object.freeze({ref:expressions.length});intern.set(key,r);expressions.push(Object.freeze({op,a,b}));}return r;
 }
 return {show,add:(a:Capacity,b:Capacity)=>combine("+",a,b),min:(a:Capacity,b:Capacity)=>combine("min",a,b),max:(a:Capacity,b:Capacity)=>combine("max",a,b),
  product:(v:readonly Capacity[])=>{let n:Capacity=1;for(const x of v)n=combine("*",n,x);return n;},expressions};
}
