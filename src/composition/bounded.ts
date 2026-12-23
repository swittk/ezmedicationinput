/** Enforceable supported fragment for registered composition. Admission is
 * a finite substitution of declared live slots. Opaque clinical values only
 * exist in deferred results, never as hidden fields of active operands. */
import { binary, unary, field, factoredPort, compileGrammar, type Port, type Grammar, type RegisteredRule,
  type Unary, type Binary, type Field, type KeyPart, type Lexeme } from "./kernel";
import { oneOf,original,shapes,setShape,type Layout,type Literal,type Domain } from "./shape";
export { oneOf,original };
type Any=any;type P=Port<Any,Any>;type RecordValue=Record<string,Any>;
const slotNames=new WeakMap<object,string>(),eq=new WeakSet<object>(),slots=new WeakMap<P,Map<string,Field<Any>>>();
export function boundedPort<I extends object,R>(id:string,layout:{readonly [K in keyof Required<I>]:Domain},options?:{lexical:"unit"|"span"}):Port<I,R>{
 const names=Object.keys(layout);const fields=Object.fromEntries(names.map(k=>[k,true]));
 const p=factoredPort<I,R>(id,fields as never);setShape(p,layout as Layout,options?.lexical);return Object.freeze(p);
}
export function lexicalFact<I,R>(p:Port<I,R>,start:number,end:number,facet:I,source:object,value:R,score=0):Lexeme<I>{
 return {port:p,start,end,value:facet,source,score,selectedResult:{value}};
}
export function slot<T,R,K extends keyof T & string>(p:Port<T,R>,name:K):Field<T,Extract<T[K],KeyPart>>{
 if(!shapes.get(p)?.layout[name])throw TypeError("Unknown bounded axis "+p.id+"."+name);
 let set=slots.get(p);if(!set)slots.set(p,set=new Map());const prior=set.get(name);if(prior)return prior as never;
 const f=Object.freeze(field(p,name,(v:T)=>v[name] as Extract<T[K],KeyPart>));slotNames.set(f,name);set.set(name,f);return f;
}
type Ref={from:0|1;name:string}|{literal:Literal};
export const fromLeft=(name:string):Ref=>({from:0,name});
export const fromRight=(name:string):Ref=>({from:1,name});
export const literal=(value:Literal):Ref=>({literal:value});
type Assign<O>={readonly [K in keyof Required<O>]:Ref};
function assignments(out:P,inputs:readonly P[],plan:RecordValue){
 const os=shapes.get(out);if(!os)throw TypeError("Uncertified result "+out.id);
 const ops:{name:string;ref:Ref}[]=[];const names=Object.keys(os.layout);
 if(Reflect.ownKeys(plan).length!==names.length)throw TypeError("Output slots not assigned exactly once at "+out.id);
 for(const name of names){const dest=os.layout[name],r:Ref=plan[name];if(!r)throw TypeError("Missing result equation "+name);
   if("literal" in r){if(dest.kind!=="finite"||!dest.values.includes(r.literal))throw TypeError("Invalid literal for "+name);}
   else{const source=shapes.get(inputs[r.from])?.layout[r.name];if(!source||dest!==source&&(source.kind!=="finite"||dest.kind!=="finite"||!source.values.every(x=>dest.values.includes(x))))
     throw TypeError("Incompatible slot projection: "+r.name+" -> "+name);}
   ops.push({name,ref:Object.freeze({...r})});
 }
 return (a:RecordValue,b?:RecordValue)=>{const v:RecordValue={};for(const {name,ref:r} of ops)
   v[name]="literal" in r?r.literal:(r.from===0?a:b!)[r.name];return v;};
}
function trusted<T extends object>(r:T){eq.add(r);return Object.freeze(r);}
function requirements<T>(items:T|undefined):T|undefined{
 if(!items)return items;
 return Object.freeze((items as any[]).map(x=>Object.freeze({...x}))) as T;
}
export function deriveUnary<I extends object,O extends object,IR,OR>(d:Omit<Unary<I,O,IR,OR>,"apply">&{assign:Assign<O>}){
 const project=assignments(d.out,[d.input],d.assign);
 return trusted(unary({...d,requires:requirements(d.requires),scopes:d.scopes&&Object.freeze([...d.scopes]),
   apply:a=>project(a.value) as O}));
}
export function deriveBinary<L extends object,R extends object,O extends object,LR,RR,OR>(d:Omit<Binary<L,R,O,LR,RR,OR>,"apply"|"index">&{assign:Assign<O>}){
 const project=assignments(d.out,[d.left,d.right],d.assign);
 return trusted(binary({...d,leftRequires:requirements(d.leftRequires),rightRequires:requirements(d.rightRequires),unify:requirements(d.unify),scopes:d.scopes&&Object.freeze([...d.scopes]),
   apply:(a,b)=>project(a.value,b.value) as O}));
}
type Row={id:string;issues:string[];leftBucket?:string;rightBucket?:string};
/** For n tokens, L distinct supplied original facts and port p with f_p
 * finite configurations and k_p live origin axes, states(p) <=
 * n(n+1)/2 * f_p * max(1,L)^k_p. Each accepted rule is a fixed substitution.
 * At one boundary/key at least one side has a proven bounded population B:
 * at most B pair attempts per actual opposite state across the whole parse.
 * Unary DAG + strictly widening binary spans process each state only once.
 * Thus the number of supports is bounded by the sum of these per-rule costs
 * plus lexical facts and unary closures, not the product of past histories.
 * Generic joins/indexing are at most polynomial for a fixed certified grammar;
 * this is not a universal linear-time bound on intervals or final rendering. */
export interface Certificate { readonly supported:boolean;readonly rows:Row[];readonly ports:{id:string;issues:string[];finiteFactor?:string;openAxes?:number}[];
 readonly nullableCycles:string[] }
function product(values:bigint[]){return values.reduce((a,b)=>a*b,1n);}
export function checkBoundedGrammar(g:Grammar):Certificate{
 const lex=new Set(g.lexicalPorts),ps=new Set<P>(g.lexicalPorts),producers=new Map<P,RegisteredRule[]>(),ruleIds=new Set<string>(),dups=new Set<string>();
 for(const r of g.phraseRules){if(ruleIds.has(r.id))dups.add(r.id);ruleIds.add(r.id);ps.add(r.out);
   let list=producers.get(r.out);if(!list)producers.set(r.out,list=[]);list.push(r);
   if(r.kind==="binary"){ps.add(r.left);ps.add(r.right);}else{ps.add(r.input);if(r.kind==="observe")ps.add(r.evidence);}}
 const names=new Map<string,P>(),colliding=new Set<string>();for(const p of ps){if(names.has(p.id)&&names.get(p.id)!==p)colliding.add(p.id);names.set(p.id,p);}
 const ports=[...ps].map(p=>{const shape=shapes.get(p),issues:string[]=[];
   if(colliding.has(p.id))issues.push("conflicting port identity for same name");
   if(!shape)issues.push("opaque/undeclared active value; no finite or original-slot schema");
   if(lex.has(p)&&!shape?.lexical)issues.push("lexical occurrence extent not licensed");
   const ds=shape&&Object.values(shape.layout);
   return {id:p.id,issues,...(ds?{finiteFactor:String(product(ds.filter(d=>d.kind==="finite").map(d=>BigInt(d.values.length)))),openAxes:ds.filter(d=>d.kind==="origin").length}:{})};
 });
 // Greatest invariant: every available producer must preserve this endpoint.
 const anchored=(left:boolean)=>{const a=new Map<P,boolean>();for(const p of ps)a.set(p,!lex.has(p)&&!!producers.get(p)?.length);
   let changed=true;while(changed){changed=false;for(const p of ps)if(a.get(p)&&!producers.get(p)!.every(r=>
     (left?r.atStart:r.atEnd)||a.get(r.kind==="binary"?(left?r.left:r.right):r.input))){a.set(p,false);changed=true;}}return a;};
 const atStart=anchored(true),atEnd=anchored(false);
 // Acyclic finite unit-derived widths give a finite interval range. A
 // recursive width is unknown; having only finitely many rules is not a bound.
 const widths=new Map<P,bigint|null>(),visiting=new Set<P>();
 const width=(p:P):bigint|null=>{if(widths.has(p))return widths.get(p)!;if(visiting.has(p))return null;
   visiting.add(p);let max:bigint|null=lex.has(p)?(shapes.get(p)?.lexical==="unit"?1n:null):0n;
   for(const r of producers.get(p)??[]){if(max===null)break;
     let n=width(r.kind==="binary"?r.left:r.input);if(n!==null&&r.kind==="binary"){const right=width(r.right);n=right===null?null:n+right;}
     if(n===null){max=null;break;}if(n>max)max=n;
   }visiting.delete(p);widths.set(p,max);return max;};
 const cycle=new Set<string>(),color=new Map<P,number>(),path:P[]=[];
 const visit=(p:P)=>{if(color.get(p)===2)return;if(color.get(p)===1){for(const q of path.slice(path.indexOf(p)))cycle.add(q.id);return;}
   color.set(p,1);path.push(p);for(const r of producers.get(p)??[])if(r.kind!=="binary")visit(r.input);path.pop();color.set(p,2);};
 for(const p of ps)visit(p);
 const rows=g.phraseRules.map(r=>{const issues:string[]=[],row:Row={id:r.id,issues};
   for(const fence of r.scopes??[])if(!lex.has(fence)||!shapes.has(fence))issues.push("scope evidence is not a certified registered lexical fact");
   if(!Number.isFinite(r.weight??0))issues.push("invalid grammar weight");
   if(dups.has(r.id))issues.push("duplicate production identifier");
   if(!eq.has(r))issues.push("admission is not an engine-owned slot equation");
   if(!shapes.has(r.out))issues.push("unbounded output facet");
   if(!r.realize)issues.push("no deferred output realization");
   if(r.kind==="observe")issues.push("observation evidence bucket not yet certified");
   const req=(p:P,rs?:readonly any[])=>{for(const x of rs??[])for(const f of [x.field,...(x.kind==="same"?[x.other]:[])])
     if(!slotNames.has(f)||f.port!==p)issues.push("opaque feature predicate");};
   if(r.kind!=="binary"){req(r.input,r.requires);if(!shapes.has(r.input))issues.push("unbounded input facet");}
   else{
     req(r.left,r.leftRequires);req(r.right,r.rightRequires);if(r.index)issues.push("opaque custom index is not a multiplicity proof");
     const L=new Set<string>(),R=new Set<string>();
     for(const pair of r.unify??[]){const l=slotNames.get(pair.left),q=slotNames.get(pair.right);
       if(!l||!q||pair.left.port!==r.left||pair.right.port!==r.right||shapes.get(r.left)?.layout[l]!==shapes.get(r.right)?.layout[q])issues.push("unproven axis equality");
       else{L.add(l);R.add(q);}}
     function bucket(p:P,bound:Set<string>,left:boolean){const shape=shapes.get(p);if(!shape)return null;
       const extent=(left?atStart:atEnd).get(p)?1n:width(p);if(extent===null)return null;
       const factors:bigint[]=[extent];for(const [k,d] of Object.entries(shape.layout))if(!bound.has(k)){
         if(d.kind==="origin")return null;factors.push(BigInt(d.values.length));}
       return product(factors);}
     const bl=bucket(r.left,L,true),br=bucket(r.right,R,false);
     row.leftBucket=bl===null?"unbounded":String(bl);row.rightBucket=br===null?"unbounded":String(br);
     if(bl===null&&br===null)issues.push("both actual endpoint/key buckets may multiply (unfixed live origin or remote span)");
   }return row;
 });
 return {supported:!ports.some(p=>p.issues.length)&&!rows.some(r=>r.issues.length)&&!cycle.size,ports,rows,nullableCycles:[...cycle]};
}
export function compileBoundedGrammar(g:Grammar){
 const certificate=checkBoundedGrammar(g);if(!certificate.supported){const issues=[
   ...certificate.ports.filter(p=>p.issues.length).map(p=>p.id+": "+p.issues.join("; ")),
   ...certificate.rows.filter(r=>r.issues.length).map(r=>r.id+": "+r.issues.join("; ")),...certificate.nullableCycles.map(n=>"equal-width cycle: "+n)];
   throw TypeError("Uncertified composition registry\n"+issues.join("\n"));}
 return {...compileGrammar(g),certificate};
}
