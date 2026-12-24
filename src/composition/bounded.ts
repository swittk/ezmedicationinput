import {compileCategoricalPairs,type CategoricalPairs} from "./kernel/selection-cover";
import {originalEndDeductions} from "./kernel/region-demand";
import {localMaskEnvelope} from "./kernel/local-mask-envelope";
import {pairedRelations,pairedStrata,boxedUnions,originalBoxes,type PhysicalBoxes} from "./kernel/paired-rule";
import {sourceWork} from "./vocabulary";
import {physicalWidth,onePhysicalFence,include,concatenate,rectangleSize,type Footprint} from "./kernel/fenced-footprint";
import {disjointUnions,unionValue,supportLicenses,indexedSupports,supportsDisjoint} from "./kernel/disjoint-support";
import {compileCoverTest,type CoverTest} from "./kernel/selection-cover";
import {orderedTest,type ScalarExpression} from "./kernel/scalar-order";
import {originalIncidence,type SourceGeometry} from "./lexical-incidence";
/** Enforceable supported fragment for registered composition. Admission is
 * a finite substitution of declared live slots. Opaque clinical values only
 * exist in deferred results, never as hidden fields of active operands. */
import { binary, unary, field, factoredPort, compileGrammar, type Port, type Grammar, type RegisteredRule,
  type Unary, type Binary, type Field, type KeyPart, type Lexeme } from "./kernel";
import { oneOf,original,tokenOccurrence,observedScalar,shapes,setShape,type LexicalExtent,type Layout,type Literal,type Domain } from "./shape";
import {genuineRegion} from "./region";
import {capacities,type BoundExpression,type Capacity} from "./cardinality";
import {catalogAllowsPair,catalogColumn,checkLexicalWork,requireLexicalWork,declaredSourceWork} from "./lexical-equations";
export {checkLexicalWork,requireLexicalWork,declaredLexical,lexRead,lexCase,lexConst} from "./lexical-equations";
import { bindLexicalMapping } from "./lexical-reading";
export { mappedLexical,readMatched,hasLexicalMapping } from "./lexical-reading";
import {isVocabulary,opaqueCoverageSource} from "./vocabulary";
export { lexicalVocabulary,tokenRunSuffix,endingSource,functionalSource,functionalTokenSource,tokenText,type VocabularyMatch } from "./vocabulary";
export { oneOf,original,tokenOccurrence,observedScalar };
type Any=any;type P=Port<Any,Any>;type RecordValue=Record<string,Any>;
const comparisonCosts=new WeakMap<object,number>(),finiteExclusionCosts=new WeakMap<object,number>();
const slotNames=new WeakMap<object,string>(),eq=new WeakSet<object>(),assignmentInfo=new WeakMap<object,Record<string,Ref>>(),slots=new WeakMap<P,Map<string,Field<Any>>>();
export function boundedPort<I extends object,R>(id:string,layout:{readonly [K in keyof Required<I>]:Domain},options?:{lexical:LexicalExtent}):Port<I,R>{
 const names=Object.keys(layout),fields:Record<string,true>={};for(const key of names)fields[key]=true;
 const p=factoredPort<I,R>(id,fields as never);setShape(p,layout as Layout,options?.lexical);bindLexicalMapping(p,options);return Object.freeze(p);
}
export function lexicalFact<I,R>(p:Port<I,R>,start:number,end:number,facet:I,source:object,value:R,score=0,preference?:string):Lexeme<I>{
 return {port:p,start,end,value:facet,source,score,preference,selectedResult:{value}};
}
export function slot<T,R,K extends keyof T & string>(p:Port<T,R>,name:K):Field<T,Extract<T[K],KeyPart>>{
 if(!shapes.get(p)?.layout[name])throw TypeError("Unknown bounded axis "+p.id+"."+name);
 let set=slots.get(p);if(!set)slots.set(p,set=new Map());const prior=set.get(name);if(prior)return prior as never;
 const f=Object.freeze(field(p,name,(v:T)=>v[name] as Extract<T[K],KeyPart>));slotNames.set(f,name);set.set(name,f);return f;
}
type Projection={from:0|1;name:string};
type BooleanUnion={side:0|1;any:readonly [string,string]};
type Ref=Projection|BooleanUnion|{literal:Literal}|{meet:readonly Literal[];left:string;right:string;bottom?:Literal};
/** Greatest common proved rank in a finite, explicitly ordered domain. */
export const finiteMeet=(left:string,right:string,...ranks:Literal[]):Ref=>Object.freeze({left,right,meet:Object.freeze([...ranks])});
/** Flat finite meet: only a property shared by both original operands survives. */
export const commonFinite=(left:string,right:string,bottom:Literal,...values:Literal[]):Ref=>Object.freeze({left,right,bottom,meet:Object.freeze([bottom,...values])});
export const fromLeft=(name:string):Ref=>({from:0,name});
export const fromRight=(name:string):Ref=>({from:1,name});
/** Disjunction of two independent boolean permissions on the same original
 * daughter. No intermediate accumulated "either" bit or ranking decision. */
export const eitherFlag=(side:0|1,a:string,b:string):Ref=>Object.freeze({side,any:Object.freeze([a,b] as const)});
export const literal=(value:Literal):Ref=>({literal:value});
type Assign<O>={readonly [K in keyof Required<O>]:Ref};
function assignments(out:P,inputs:readonly P[],plan:RecordValue,guards:readonly (readonly any[]|undefined)[]=[]){
 const os=shapes.get(out);if(!os)throw TypeError("Uncertified result "+out.id);
 const ops:{name:string;ref:Ref}[]=[];const names=Object.keys(os.layout);
 if(Reflect.ownKeys(plan).length!==names.length)throw TypeError("Output slots not assigned exactly once at "+out.id);
 for(const name of names){const dest=os.layout[name],r:Ref=plan[name];if(!r)throw TypeError("Missing result equation "+name);
   if("literal" in r){if(!(dest.kind==="scalar"&&dest.nullable&&r.literal===null) && (dest.kind!=="finite"||dest.values.indexOf(r.literal)<0))throw TypeError("Invalid literal for "+name);}
   else if("any" in r){
     const source=shapes.get(inputs[r.side])?.layout,boolean=(x:typeof dest|undefined)=>x?.kind==="finite"&&x.values.every(v=>typeof v==="boolean");
     if(!source||!Object.isFrozen(r.any)||r.any.length!==2||!boolean(source[r.any[0]])||!boolean(source[r.any[1]])||
        dest.kind!=="finite"||dest.values.indexOf(true)<0||dest.values.indexOf(false)<0)throw TypeError("Invalid finite boolean disjunction for "+name);
   }
   else if("meet" in r){
     const l=shapes.get(inputs[0])?.layout[r.left],q=shapes.get(inputs[1])?.layout[r.right];
     if(dest.kind!=="finite"||l?.kind!=="finite"||q?.kind!=="finite"||!Object.isFrozen(r.meet)||new Set(r.meet).size!==r.meet.length||
       !r.meet.every(x=>dest.values.indexOf(x)>=0)||!l.values.every(x=>r.meet.indexOf(x)>=0)||!q.values.every(x=>r.meet.indexOf(x)>=0))
       throw TypeError("Invalid finite rank meet for "+name);
   }
   else{const input=inputs[r.from],source=shapes.get(input)?.layout[r.name];
     let compatible=source===dest;
     if(source?.kind==="finite"&&dest.kind==="finite"){
       let admitted=source.values;
       for(const g of guards[r.from]??[])if(g.field?.port===input&&slotNames.get(g.field)===r.name)
         if(g.kind==="is")admitted=admitted.filter(v=>v===g.value);else if(g.kind==="oneOf")admitted=admitted.filter(v=>g.values.indexOf(v)>=0);
       compatible=admitted.every(v=>dest.values.indexOf(v)>=0);
     }
     if(!source||!compatible)throw TypeError("Incompatible slot projection: "+r.name+" -> "+name);}
   ops.push({name,ref:Object.freeze({...r})});
 }
 return (a:RecordValue,b?:RecordValue)=>{const v:RecordValue={};for(const {name,ref:r} of ops)
   v[name]="literal" in r?r.literal:"any" in r?((r.side===0?a:b!)[r.any[0]]||(r.side===0?a:b!)[r.any[1]]):"bottom" in r?(a[r.left]===b![r.right]?a[r.left]:r.bottom):"meet" in r?r.meet[Math.min(r.meet.indexOf(a[r.left]),r.meet.indexOf(b![r.right]))]:(r.from===0?a:b!)[r.name];return v;};
}
function trusted<T extends object>(r:T,assign:Record<string,Ref>){const plan:Record<string,Ref>={};for(const k of Object.keys(assign))plan[k]=Object.freeze({...assign[k]});assignmentInfo.set(r,Object.freeze(plan));eq.add(r);return Object.freeze(r);}
function requirements<T>(items:T|undefined):T|undefined{
 if(!items)return items;
 return Object.freeze((items as any[]).map(x=>Object.freeze(x.kind==="oneOf"?{...x,values:Object.freeze(x.values.slice())}:{...x}))) as T;
}
type OrderConstraint={readonly lower:ScalarExpression;readonly upper:ScalarExpression;readonly strict?:true;readonly reverse?:true};
type OrderPlan=OrderConstraint | readonly OrderConstraint[];
function orderPlan(left:P,right:P,plan?:OrderPlan){
 if(!plan)return;
 const entries:readonly OrderConstraint[]=Array.isArray(plan)?plan:([plan] as readonly OrderConstraint[]);
 const ll=shapes.get(left)!.layout,rr=shapes.get(right)!.layout;
 const tests=entries.map(c=>c.reverse?{test:orderedTest(rr,c.upper,ll,c.lower,c.strict),reverse:true}:{test:orderedTest(ll,c.lower,rr,c.upper,c.strict),reverse:false});
 return {steps:tests.reduce((s,x)=>s+x.test.steps,0),accept:(a:object,b:object)=>{for(const x of tests){
   if(!x.test.accept((x.reverse?b:a) as RecordValue,(x.reverse?a:b) as RecordValue))return false;
 }return true;}};
}
export function deriveUnary<I extends object,O extends object,IR,OR>(d:Omit<Unary<I,O,IR,OR>,"apply"|"selectedInputs">&{selectedInputs:"left"|"none";assign:Assign<O>;atMost?:OrderPlan;compatibleOperandsOf?:RegisteredRule}){
 const project=assignments(d.out,[d.input],d.assign,[d.requires]),checks=orderPlan(d.input,d.input,d.atMost);
 const rule=trusted(unary({...d,requires:requirements(d.requires),scopes:d.scopes&&Object.freeze([...d.scopes]),
   apply:a=>checks&&!checks.accept(a.value,a.value)?undefined:project(a.value) as O}),d.assign);
 if(checks)comparisonCosts.set(rule,checks.steps);return rule;
}
/** The entire candidate is one actually issued scope pair. There is no
 * registration form for "enumerate every reachable entry/exit interval".
 * The hidden selected body is read only to emit the winning source. */
export function pairedSeries<I extends object,O extends object,IR,OR,A,M,T extends object>(d:{
 id:string;boxes:PhysicalBoxes;out:Port<O,OR>;assign:Assign<O>;stem:Port<T,A>;key:keyof T&string;kind:Literal;link:Port<any,M>;
 realize:(path:readonly ({marker:false;selected:import("./kernel").Selected<A>}|{marker:true;selected:import("./kernel").Selected<M>})[])=>OR}){
 const rule=deriveUnary({id:d.id,input:d.boxes.opening,out:d.out,assign:d.assign,selectedInputs:"none",realize:()=>{throw Error("Selected series requires its original paired demand");}});
 pairedRelations.set(rule,Object.freeze({boxes:d.boxes,stem:d.stem,link:d.link,reverse:d.boxes.closing,stemKey:d.key,value:d.kind,realize:d.realize as any}));return rule;
}
/** A closed finite cooccurrence restriction. It can only remove an otherwise
 * admitted pair; it offers no endpoint, key, cardinality or reachability proof. */
type FinitePattern<T> = Partial<{readonly [K in keyof T]:Extract<T[K],Literal>}>;
function matchesFinite(p:P,pattern:object){
 const entries=Object.keys(pattern).map(k=>[k,(pattern as RecordValue)[k]] as const),layout=shapes.get(p)!.layout;
 if(!entries.length)throw TypeError("A cooccurrence restriction needs both daughters");
 for(const [k,v] of entries){const d=layout[k];if(d?.kind!=="finite"||d.values.indexOf(v)<0)throw TypeError("Cooccurrence needs an original finite slot on "+p.id+"."+k);}
 return (f:RecordValue)=>{for(const [k,v] of entries)if(f[k]!==v)return false;return true;};
}
export function deriveBinary<L extends object,R extends object,O extends object,LR,RR,OR>(d:Omit<Binary<L,R,O,LR,RR,OR>,"apply"|"index"|"selectedInputs">&{selectedInputs:import("./kernel/selected-result").SelectedInputs;assign:Assign<O>;
 /** A fixed scalar comparison narrows admission. It is NOT an equality
  * posting key and supplies no density, span or work evidence to the compiler. */
 /** Only witnessed inequality can distinguish candidates. An unfilled slot is never evidence of difference. */
 categorical?:CategoricalPairs;cover?:CoverTest;different?:readonly (readonly [keyof L&string,keyof R&string])[];excludes?:{readonly left:FinitePattern<L>;readonly right:FinitePattern<R>};atMost?:OrderPlan;compatibleOperandsOf?:RegisteredRule}){
 const categorical=d.categorical&&compileCategoricalPairs(shapes.get(d.left)!.layout,shapes.get(d.right)!.layout,d.categorical);
 const cover=d.cover&&compileCoverTest(shapes.get(d.left)!.layout,shapes.get(d.right)!.layout,d.cover);
 const apart=d.different&&Object.freeze(d.different.map(([a,b])=>{const x=shapes.get(d.left)?.layout[a],y=shapes.get(d.right)?.layout[b];if(!x||x!==y||x.kind!=="scalar"&&x.kind!=="finite")throw TypeError("Inequality needs the same original value domain");return Object.freeze([a,b] as const);}));
 const differs=(a:RecordValue,b:RecordValue)=>apart!.some(([l,r])=>a[l]!=null&&b[r]!=null&&a[l]!==b[r]);
 const blocked=d.excludes&&{l:matchesFinite(d.left,d.excludes.left),r:matchesFinite(d.right,d.excludes.right)};
 const arg=d.declaredArgument;
 if(arg){const source=arg.side==="left"?d.left:d.right,kind=shapes.get(source)?.layout[arg.slot];
  if(kind?.kind!=="finite"||kind.values.some(v=>typeof v!=="boolean")||d.selectedInputs!=="both"&&d.selectedInputs!==arg.side)
    throw TypeError("Declared argument priority requires a selected boolean source slot on "+source.id);}
 const project=assignments(d.out,[d.left,d.right],d.assign,[d.leftRequires,d.rightRequires]),checks=orderPlan(d.left,d.right,d.atMost);
 const license=d.compatibleOperandsOf,ks=license&&disjointUnions.get(license);
 if(license&&(!ks||ks.some(k=>[d.left,d.right].some(p=>{
   const x=shapes.get(p)?.layout[k];return x?.kind!=="finite"||x.values.some(v=>v!==true&&v!==false);
 }))))throw TypeError("Operand license requires the original disjoint role facets");
 const rule=trusted(binary({...d,declaredArgument:arg&&Object.freeze({...arg}),unlessFollowedBy:d.unlessFollowedBy&&Object.freeze([...d.unlessFollowedBy]),indivisibleAtSplit:d.indivisibleAtSplit&&Object.freeze([...d.indivisibleAtSplit]),leftRequires:requirements(d.leftRequires),rightRequires:requirements(d.rightRequires),unify:requirements(d.unify),scopes:d.scopes&&Object.freeze([...d.scopes]),
   apply:(a,b)=>categorical&&!categorical.accept(a.value as RecordValue,b.value as RecordValue)||cover&&!cover.accept(a.value as RecordValue,b.value as RecordValue)||apart&&!differs(a.value,b.value)||blocked&&blocked.l(a.value)&&blocked.r(b.value)||ks&&!supportsDisjoint(ks,a.value as RecordValue,b.value as RecordValue)||checks&&!checks.accept(a.value,b.value)?undefined:project(a.value,b.value) as O}),d.assign);
 if(blocked)finiteExclusionCosts.set(rule,Object.keys(d.excludes!.left).length+Object.keys(d.excludes!.right).length);if(checks||apart||cover||categorical||arg)comparisonCosts.set(rule,(arg?1:0)+(categorical?.steps??0)+(checks?.steps??0)+(apart?.length??0)+(cover?.steps??0));if(ks){supportLicenses.set(rule,license!);indexedSupports.set(rule,ks);}return rule;
}

/** Merge independent, nonempty valences only. Every active field of the
 * operand is a registered boolean slot. Neither the historical value nor
 * a clinical string can influence applicability; overlapping evidence must
 * first form an actual alternative/coordination through its own relation. */
export function disjointUnion<I extends object,R>(d:{id:string;port:Port<I,R>;boxes?:PhysicalBoxes;originalOnly?:readonly (keyof I&string)[];selectedInputs:import("./kernel/selected-result").SelectedInputs;realize:(facet:I,l:import("./kernel").Selected<R>,r:import("./kernel").Selected<R>)=>R}){
 const p=d.port,shape=shapes.get(p),fields=Object.keys(shape?.layout??{}),irreducible=new Set<string>(d.originalOnly),ks=fields.filter(k=>!irreducible.has(k));
 if(irreducible.size+ks.length!==fields.length || !ks.length||!shape||fields.some(k=>{const v=shape.layout[k];return v.kind!=="finite"||v.values.length!==2||v.values.indexOf(true)<0||v.values.indexOf(false)<0;}))
   throw TypeError("Disjoint valences require an exact finite boolean slot set");
 const rule=binary({id:d.id,left:p,right:p,out:p,selectedInputs:d.selectedInputs,realize:d.realize,apply:(a,b)=>{const out=unionValue(ks,a.value as RecordValue,b.value as RecordValue);
   if(out)for(const k of irreducible)out[k]=false;return out as I|undefined;}});
 if(d.boxes){if(!originalBoxes(d.boxes))throw TypeError("Unregistered physical grouping");boxedUnions.set(rule,d.boxes);}
 Object.freeze(ks);disjointUnions.set(rule,ks);indexedSupports.set(rule,ks);eq.add(rule);return Object.freeze(rule);
}
type Row={id:string;issues:string[];series?:{stemWidth:string;stemPerStart:string;linkWidth:string;linkPerStart:string;demandsPerStart:number;demandsPerEnd:number};disjointWork?:{symbolicSafeRows:string;sourceSafeRows?:number;sourceIntervals?:number;sourceSteps?:number;charge:"leftRows+rightRows"};scalarSteps?:number;finiteExclusionSteps?:number;leftBucket?:string;rightBucket?:string;pairFactor?:string};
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
export interface DisjointExtentEvidence {port:string;direction:"start"|"end";fixedWidth:Capacity;nonemptyConfigurations:Capacity;fixedOnlyPerEndpoint:Capacity;extentUnit?:"physical-enclosure-ribbon";domainsAtEndpoint?:number;sealedSeries?:{roles:readonly string[];source:string;atEndpoint:Capacity}[];allStatesAtEndpoint?:Capacity;supportIndex:{activeSlots:number;maxCommonChecksAtFrozenSplit:Capacity;maxColdWordReadsAtFrozenSplit:Capacity;maxWordReadsAtInterleavedSplit:Capacity};variableAtoms:{roles:readonly string[];source:string;atEndpoint:Capacity|null;neighborWidth:Capacity;statesPerOriginal:Capacity;statesAtOneEndpoint:Capacity}[]}
export interface FencedExtentEvidence {rule:string;side:"left"|"right";port:string;fixedWidth:number;ordinaryRoots:Capacity;variable:{rectangles:{near:number;far:number}[];endpoints:number;roots:Capacity}[];upper:Capacity}
export interface Certificate {readonly fencedExtentEvidence:readonly FencedExtentEvidence[]; readonly disjointExtentEvidence:readonly DisjointExtentEvidence[]; readonly supported:boolean;readonly rows:Row[];readonly ports:{id:string;issues:string[];finiteFactor?:string;openAxes?:number}[];
 readonly boundExpressions:readonly BoundExpression[];readonly nullableCycles:string[]; readonly global:{port:string;via:string;finiteSourceWidth?:string}[]; readonly unboundedExtents:string[] }
export function checkBoundedGrammar(g:Grammar):Certificate{return boundedCertificate(g);}
function boundedCertificate(g:Grammar,input?:SourceGeometry,staticPivots?:ReadonlySet<string>):Certificate{
 const cap=capacities(),product=cap.product;
 const installedRules=new Set(g.phraseRules),lex=new Set(g.lexicalPorts),ps=new Set<P>(g.lexicalPorts),producers=new Map<P,RegisteredRule[]>(),ruleIds=new Set<string>(),dups=new Set<string>();
 for(const r of g.phraseRules){if(ruleIds.has(r.id))dups.add(r.id);ruleIds.add(r.id);ps.add(r.out);
   let list=producers.get(r.out);if(!list)producers.set(r.out,list=[]);list.push(r);
   if(r.kind==="binary"){ps.add(r.left);ps.add(r.right);}else{ps.add(r.input);if(r.kind==="observe")ps.add(r.evidence);}}
 const names=new Map<string,P>(),colliding=new Set<string>();for(const p of ps){if(names.has(p.id)&&names.get(p.id)!==p)colliding.add(p.id);names.set(p.id,p);}
 const ports=[...ps].map(p=>{const shape=shapes.get(p),issues:string[]=[];
   if(colliding.has(p.id))issues.push("conflicting port identity for same name");
   if(!shape)issues.push("opaque/undeclared active value; no finite or original-slot schema");
   if(lex.has(p)&&!shape?.lexical)issues.push("lexical occurrence extent not licensed");
   const ds=shape&&Object.keys(shape.layout).map(k=>shape.layout[k]);
   return {id:p.id,issues,...(ds?{finiteFactor:cap.show(product(ds.filter(d=>d.kind==="finite").map(d=>d.values.length))),openAxes:ds.filter(d=>d.kind!=="finite").length}:{})};
 });
 // Greatest invariant: every available producer must preserve this endpoint.
 const anchored=(left:boolean)=>{const a=new Map<P,boolean>();for(const p of ps)a.set(p,!lex.has(p)&&!!producers.get(p)?.length);
   let changed=true;while(changed){changed=false;for(const p of ps)if(a.get(p)&&!producers.get(p)!.every(r=>
     (left?r.atStart:r.atEnd)||a.get(r.kind==="binary"?(left?r.left:r.right):r.input))){a.set(p,false);changed=true;}}return a;};
 const atStart=anchored(true),atEnd=anchored(false);
 // Acyclic finite unit-derived widths give a finite interval range. A
 // recursive width is unknown; having only finitely many rules is not a bound.
 type Filters=ReadonlyMap<string,Literal>;const empty:Filters=new Map();
 const valid=(p:P,name:string,v:unknown)=>{const d=shapes.get(p)?.layout[name];return d?.kind==="finite"&&d.values.indexOf(v as Literal)!==-1;};
 function imposed(p:P,rs?:readonly any[]){const m=new Map<string,Literal>();for(const c of rs??[]){
   const k=slotNames.get(c.field);if(c.kind==="is"&&k&&valid(p,k,c.value))m.set(k,c.value as Literal);
 }return m;}
 // Constraint sets are never edited once made. A proof visits few distinct
 // ones from many states. Equal sets are one object, identified by the
 // complete ascending sequence of numbered conditions.
 type Condition={readonly name:string;readonly value:Literal};
 type Interned={readonly id:number;readonly codes:readonly number[];readonly filters:Filters};
 const conditions:Condition[]=[],conditionCodes=new Map<string,Map<Literal,number>>(),interned=new WeakMap<Filters,Interned>();
 const code=(name:string,value:Literal)=>{let of=conditionCodes.get(name);if(!of)conditionCodes.set(name,of=new Map());
   let n=of.get(value);if(n===undefined){of.set(value,n=conditions.length);conditions.push({name,value});}return n;};
 const filterSets:Filters[]=[empty],noConditions:Interned={id:0,codes:[],filters:empty};interned.set(empty,noConditions);
 // Intern only sets the proof actually asks about. The original prefix trie
 // retained a complete Map, numeric vector and child Map for every prefix,
 // including prefixes that never denoted any reachable equation.
 const internedSets=new Map<string,Interned>();
 function internCodes(codes:readonly number[]):Interned{
   if(!codes.length)return noConditions;
   const key=codes.join(","),known=internedSets.get(key);if(known)return known;
   const filters=new Map<string,Literal>();for(const c of codes){const v=conditions[c];filters.set(v.name,v.value);}
   const row:Interned={id:filterSets.length,codes,filters};filterSets.push(filters);interned.set(filters,row);internedSets.set(key,row);return row;
 }
 const intern=(f:Filters):Interned=>{let known=interned.get(f);
   if(!known)interned.set(f,known=internCodes([...f].map(([k,v])=>code(k,v)).sort((a,b)=>a-b)));return known;};
 const shared=(f:Filters)=>intern(f).filters;
 const portNumbers=new Map<P,number>([...ps].map((p,i)=>[p,i]));
 const filterId=(p:P,f:Filters)=>intern(f).id*ps.size+portNumbers.get(p)!;
 // The rules that can still produce a state, each with the states it needs.
 // Widths, densities, endpoints and roots all walk these same transitions,
 // so each is derived once and kept as three numbers: the rule and the
 // constraint sets of its operands. The table grows with the distinct
 // states of the grammar, never with the queries made about them.
 const ruleList=g.phraseRules,transitions=new Map<number,Int32Array>(),ruleIndex=new Map(ruleList.map((r,i)=>[r,i]));
 type Arrival={readonly r:RegisteredRule;readonly ds:readonly (readonly [P,Filters])[]};
 function arrivals(p:P,f:Filters):Arrival[]{
   const tag=filterId(p,f);let rows=transitions.get(tag);
   if(!rows){const found:number[]=[];for(const r of producers.get(p)??[]){const ds=dependencies(r,f);
       if(ds)found.push(ruleIndex.get(r)!,intern(ds[0][1]).id,ds.length>1?intern(ds[1][1]).id:-1);}
     transitions.set(tag,rows=Int32Array.from(found));}
   const all:Arrival[]=[];for(let i=0;i<rows.length;i+=3){const r=ruleList[rows[i]],{operands}=declaredOperands(r),left:[P,Filters]=[operands[0],filterSets[rows[i+1]]];
     all.push({r,ds:rows[i+2]<0?[left]:[left,[operands[1],filterSets[rows[i+2]]]]});}
   return all;
 }
 // A consumer may project a singleton back through a copied field (or
 // through actual operand equalities). A producer whose finite admission
 // excludes that value cannot contribute to that consumer's population.
 // Leave absent/unknown values and unrelated daughters unconstrained.
 const memberships=new Map<RegisteredRule,{side:number;key:string;allowed:readonly Literal[]}[]>();
 for(const r of ruleList){
   const reqs=r.kind==="binary"?[r.leftRequires,r.rightRequires]:[r.requires];
   const operands=r.kind==="binary"?[r.left,r.right]:[r.input];
   for(let i=0;i<reqs.length;i++)for(const x of reqs[i]??[])if(x.kind==="oneOf"&&x.field.port===operands[i]){
     const key=slotNames.get(x.field);if(key===undefined)continue;
     let list=memberships.get(r);if(!list)memberships.set(r,list=[]);
     list.push({side:i,key,allowed:x.values as readonly Literal[]});
   }
 }
 // If two projected fields must come from the same earlier daughter,
 // trace that necessary pair through all producers to a genuine lexical
 // row. Cycles create no new values: a finite proof must terminate at an
 // original row or at an operation that need not copy both fields. Such
 // an unknown/independent origin always stays possible.
 const pairMemo=new Map<number,boolean>();
 function possiblePair(p:P,a:string,u:Literal,b:string,v:Literal):boolean{
  type Node={q:P;a:string;u:Literal;b:string;v:Literal;id:number};
  const node=(q:P,a:string,u:Literal,b:string,v:Literal):Node=>{
   const keys=[code(a,u),code(b,v)].sort((i,j)=>i-j);
   return {q,a,u,b,v,id:internCodes(keys).id*ps.size+portNumbers.get(q)!};
  };
  if(a===b)return u===v;
  const root=node(p,a,u,b,v),prior=pairMemo.get(root.id);if(prior!==undefined)return prior;
  const work=[root],seen=new Set<number>();const yes=()=>{pairMemo.set(root.id,true);return true;};
  while(work.length){const n=work.pop()!;if(seen.has(n.id))continue;seen.add(n.id);
   const q=n.q,known=pairMemo.get(n.id);
   if(known===true)return yes();if(known===false)continue;
   if(lex.has(q)&&catalogAllowsPair(q,n.a,n.u,n.b,n.v))return yes();
   for(const r of producers.get(q)??[]){if(!live.has(r))continue;
    const plan=assignmentInfo.get(r),l=plan?.[n.a],m=plan?.[n.b];
    if(!l||!m)return yes();
    if(("literal" in l&&l.literal!==n.u)||("literal" in m&&m.literal!==n.v))continue;
    // A non-bottom common value must occur on both daughters. An ordered
    // minimum or a bottom result does not have this property.
    const origin=(x:Ref,value:Literal,i:number)=>"from" in x&&x.from===i?x.name:
     "bottom" in x&&x.bottom!==value?(i===0?x.left:x.right):undefined;
    const {operands}=declaredOperands(r);let linked=false,conflict=false;
    for(let i=0;i<operands.length;i++){const x=origin(l,n.u,i),y=origin(m,n.v,i);
     const reqs=(r.kind==="binary"?(i?r.rightRequires:r.leftRequires):r.requires)??[];
     for(const c of reqs){const k=slotNames.get(c.field);if(k===undefined||c.field.port!==operands[i])continue;
      if((k===x&&(c.kind==="is"?c.value!==n.u:c.kind==="oneOf"&&c.values.indexOf(n.u)<0))||
         (k===y&&(c.kind==="is"?c.value!==n.v:c.kind==="oneOf"&&c.values.indexOf(n.v)<0)))conflict=true;}
    }
    if(conflict)continue;
    for(let i=0;i<operands.length;i++){const x=origin(l,n.u,i),y=origin(m,n.v,i);
     if(x===undefined||y===undefined)continue;linked=true;
     if(x===y){if(n.u===n.v)return yes();}
     else work.push(node(operands[i],x,n.u,y,n.v));
     // One necessary same-daughter witness suffices; ignoring the other
     // daughter only overestimates, never suppresses actual derivations.
     break;
    }
    if(!linked)return yes();
   }
  }
  for(const id of seen)pairMemo.set(id,false);return false;
 }
 function dependencies(r:RegisteredRule,want:Filters):readonly [P,Filters][]|null{
   if(!live.has(r))return null;
   const back=backward(r),goSlow=!back||back.meets?.some(([k,b])=>want.has(k)&&want.get(k)!==b);
   const ds=goSlow?deriveDependencies(r,want):project(back!,intern(want).codes);
   if(ds){const list=memberships.get(r);if(list)for(const {side,key,allowed} of list){
     const values=ds[side][1];if(values.has(key)&&allowed.indexOf(values.get(key)!)<0)return null;
     if(!values.has(key)&&want.size){const q=ds[side][0];for(const [k,v] of values){
       if(!want.has(k))continue;
       if(allowed.every(u=>!possiblePair(q,key,u,k,v)))return null;
     }}
   }}
   return ds;
 }
 // Back-propagate only genuine finite equality conditions through the same
 // immutable slot substitutions consumed by runtime. A missing constraint
 // over-approximates possible producers; it never licenses a shortcut.
 const operandInfo=new Map<RegisteredRule,{operands:readonly P[];own:readonly Filters[]}>();
 /** A rule's daughters with the constraints it imposes on them itself. */
 function declaredOperands(r:RegisteredRule){let info=operandInfo.get(r);
   if(!info)operandInfo.set(r,info=r.kind==="binary"?{operands:[r.left,r.right],own:[imposed(r.left,r.leftRequires),imposed(r.right,r.rightRequires)]}
     :{operands:[r.input],own:[imposed(r.input,r.requires)]});return info;}
 // A rule without equalities between slots sends every single condition on its
 // result to a fixed place: nowhere, one operand condition, or a conflict.
 // Work that out once per condition; a set of them is then a sorted merge.
 type Backward={meets?:readonly (readonly [string,Literal])[];operands:readonly P[];own:readonly (readonly number[])[];plan?:Record<string,Ref>;steps:(readonly [operand:number,code:number]|"free"|"never"|undefined)[]};
 const backwards=new Map<RegisteredRule,Backward|null>();
 function backward(r:RegisteredRule):Backward|null{const old=backwards.get(r);if(old!==undefined)return old;
   const {operands,own}=declaredOperands(r),reqs=r.kind==="binary"?[...r.leftRequires??[],...r.rightRequires??[]]:r.requires??[];
   const plain=!(r.kind==="binary"&&r.unify?.length)&&!reqs.some(x=>x.kind==="same"),settled=plain?operands.map((q,i)=>settle(q,own[i])):[];
   const plan=assignmentInfo.get(r),meets:[string,Literal][]=[];for(const k in plan){const a=plan[k];if("bottom" in a)meets.push([k,a.bottom!]);else if("any" in a)meets.push([k,true]);}
   const made=plain&&settled.every(f=>f)?{operands,own:settled.map(f=>intern(f!).codes),plan,meets:meets.length?meets:undefined,steps:[]}:null;
   backwards.set(r,made);return made;}
 function step(b:Backward,c:number){const known=b.steps[c];if(known)return known;
   const {name,value}=conditions[c],a=b.plan?.[name];let to:Backward["steps"][number]="free";
   if(a&&"literal" in a)to=a.literal===value?"free":"never";
   else if(a&&"from" in a){const q=b.operands[a.from],values=reach.get(q)?.get(a.name);
     to=!valid(q,a.name,value)||values&&!values.has(value)?"never":values?.size===1?"free":[a.from,code(a.name,value)];}
   return b.steps[c]=to;}
 function project(b:Backward,want:readonly number[]):[P,Filters][]|null{
   const codes=b.own.map(own=>own.slice());
   for(const c of want){const to=step(b,c);if(to==="never")return null;if(to==="free")continue;
     const [i,add]=to,list=codes[i],{name,value}=conditions[add];let at=list.length,present=false;
     for(let k=0;k<list.length;k++){if(list[k]===add){present=true;break;}if(conditions[list[k]].name===name&&conditions[list[k]].value!==value)return null;}
     if(present)continue;while(at&&list[at-1]>add)at--;list.splice(at,0,add);}
   return b.operands.map((p,i)=>[p,internCodes(codes[i]).filters]);
 }
 function deriveDependencies(r:RegisteredRule,want:Filters):[P,Filters][]|null{
   const {operands,own}=declaredOperands(r),plan=assignmentInfo.get(r);
   if(plan)for(const [name,v] of want){const a=plan[name];if(a&&"literal" in a&&a.literal!==v)return null;}
   const filters=own.map(f=>new Map(f));
   if(plan)for(const [name,v] of want){const a=plan[name];
     const bind=(side:0|1,k:string)=>{const f=filters[side];if(!valid(operands[side],k,v)||f.has(k)&&f.get(k)!==v)return false;f.set(k,v);return true;};
     if(a&&"from" in a&&!bind(a.from,a.name))return null;
     // False is possible only if BOTH witnessed flags are false. A true
     // union does not license choosing either input as a definite witness.
     if(a&&"any" in a&&v===false&&(!bind(a.side,a.any[0])||!bind(a.side,a.any[1])))return null;
     // A flat meet returns a nonbottom v only for (v,v). Bottom may also
     // result from different operands; an ordered minimum has no such inverse.
     if(a&&"bottom" in a&&a.bottom!==v&&(!bind(0,a.left)||!bind(1,a.right)))return null;
   }
   // True equality can refine a remote daughter even when the result only
   // forwards one side. A variable-span sibling must not poison a conditioned
   // numerical range if the original join requires *both* endpoints unitless.
   const pair=(i:number,x:Field<Any>,j:number,y:Field<Any>):number=>{
     const a=slotNames.get(x),b=slotNames.get(y);if(!a||!b||x.port!==operands[i]||y.port!==operands[j])return 0;
     const av=filters[i].get(a),bv=filters[j].get(b);
     if(av!==undefined&&bv!==undefined)return av===bv?0:-1;
     if(av!==undefined){if(!valid(operands[j],b,av))return 0;filters[j].set(b,av);return 1;}
     if(bv!==undefined){if(!valid(operands[i],a,bv))return 0;filters[i].set(a,bv);return 1;}
     return 0;
   };
   const reqs=r.kind==="binary"?[r.leftRequires,r.rightRequires]:[r.requires];
   for(let change=1;change;){change=0;
     if(r.kind==="binary")for(const x of r.unify??[]){const n=pair(0,x.left,1,x.right);if(n<0)return null;change+=n;}
     for(let i=0;i<reqs.length;i++)for(const x of reqs[i]??[])if(x.kind==="same"){const n=pair(i,x.field,i,x.other);if(n<0)return null;change+=n;}
   }
   const settled:[P,Filters][]=[];
   for(let i=0;i<operands.length;i++){const f=settle(operands[i],filters[i]);if(!f)return null;settled.push([operands[i],f]);}
   return settled;
 }
 // Which values can a finite slot ever carry? The least fixed point of the
 // same slot equations over the registered sources, or over the facts of one
 // tape. It over-approximates each slot separately, so a value outside it
 // occurs in no derivation, and a rule without all its operands never fires.
 type Reach=ReadonlyMap<string,ReadonlySet<Literal>>;
 const live=new Set<RegisteredRule>(),reach=reachable();
 function reachable():ReadonlyMap<P,Reach>{
   const found=new Map<P,Map<string,Set<Literal>>>(),none:ReadonlySet<Literal>=new Set();
   const finite=(p:P)=>{const layout=shapes.get(p)?.layout??{},all:[string,readonly Literal[]][]=[];
     for(const k of Object.keys(layout)){const d=layout[k];if(d.kind==="finite")all.push([k,d.values]);}return all;};
   let changed=true;
   const offer=(p:P,k:string,values:Iterable<Literal>)=>{const at=found.get(p)!;let to=at.get(k);if(!to)at.set(k,to=new Set());
     for(const v of values)if(!to.has(v)){to.add(v);changed=true;}};
   const occurs=(p:P)=>{if(!found.has(p)){found.set(p,new Map());changed=true;}};
   for(const p of lex){const seen=input?input.observed(p):undefined;if(input&&!seen)continue;
     occurs(p);for(const [k,values] of finite(p))offer(p,k,seen?.get(k)??values);}
   /** Operand values that survive the rule's own requirements and equalities. */
   const admitted=(r:RegisteredRule)=>{
     const {operands}=declaredOperands(r);if(operands.some(q=>!found.has(q)))return null;
     const local=operands.map(q=>new Map<string,ReadonlySet<Literal>>(found.get(q)!));
     const keep=(i:number,k:string|undefined,test:(v:Literal)=>boolean)=>{const now=k===undefined?undefined:local[i].get(k);if(!now)return true;
       const left=new Set([...now].filter(test));local[i].set(k!,left);return left.size>0;};
     const equal=(i:number,x:Field<Any>,j:number,y:Field<Any>)=>{const a=slotNames.get(x),b=slotNames.get(y);
       if(a===undefined||b===undefined||x.port!==operands[i]||y.port!==operands[j])return true;
       const av=local[i].get(a),bv=local[j].get(b);return !av||!bv||keep(i,a,v=>bv.has(v))&&keep(j,b,v=>av.has(v));};
     const reqs=r.kind==="binary"?[r.leftRequires,r.rightRequires]:[r.requires];
     for(let i=0;i<reqs.length;i++)for(const x of reqs[i]??[]){
       if(x.field.port!==operands[i])continue;
       if(x.kind==="is"&&!keep(i,slotNames.get(x.field),v=>v===x.value))return null;
       if(x.kind==="oneOf"&&!keep(i,slotNames.get(x.field),v=>x.values.indexOf(v)>=0))return null;
       if(x.kind==="same"&&!equal(i,x.field,i,x.other))return null;}
     if(r.kind==="binary")for(const x of r.unify??[])if(!equal(0,x.left,1,x.right))return null;
     return local;
   };
   while(changed){changed=false;for(const r of g.phraseRules){
     const local=admitted(r);if(!local)continue;
     live.add(r);occurs(r.out);const plan=assignmentInfo.get(r),roles=disjointUnions.get(r);
     for(const [k,values] of finite(r.out)){const e=plan?.[k];
       // A union repeats its operands' own roles and clears the others.
       if(roles)offer(r.out,k,roles.indexOf(k)<0?[false]:none);
       else if(e&&"literal" in e)offer(r.out,k,[e.literal]);
       else if(e&&"from" in e)offer(r.out,k,local[e.from].get(e.name)??values);
       else offer(r.out,k,values);}
   }}
   return found;
 }
 /** How many values one finite slot can take here. */
 const choices=(p:P,k:string,values:readonly unknown[])=>reach.get(p)?.get(k)?.size??values.length;
 /** Conditions that every reachable value meets say nothing, and one that none
  * meets excludes the state. Only the others distinguish states, so the proof
  * enumerates the slots that can vary here, not every declared combination. */
 function settle(p:P,f:Filters):Filters|null{
   const at=reach.get(p);if(!at)return null;
   let open=f;for(const [k,v] of f){const values=at.get(k);if(!values)continue;if(!values.has(v))return null;
     if(values.size===1){if(open===f)open=new Map(f);(open as Map<string,Literal>).delete(k);}}
   return shared(open);
 }
 // A disjoint union expression over k Boolean slots contains at most k
 // nonempty leaves. Other routes out of the same port may not reset its
 // rank via a different production. Check the actual dependency graph --
 // no port name or asserted user height can authorize that induction.
 const unionRanks=new Map<P,number>(),unionRoles=new Map<P,readonly string[]>();
 for(const p of ps){const rs=producers.get(p)??[],u=rs.find(r=>disjointUnions.has(r));if(!u)continue;
   const seen=new Set<P>(),todo:P[]=[];for(const r of rs)if(!disjointUnions.has(r))
     todo.push(...(r.kind==="binary"?[r.left,r.right]:[r.input]));
   let safe=true;while(todo.length){const q=todo.pop()!;if(q===p){safe=false;break;}if(seen.has(q))continue;seen.add(q);
     for(const r of producers.get(q)??[])todo.push(...(r.kind==="binary"?[r.left,r.right]:[r.input]));}
   const roles=disjointUnions.get(u)!;
   // A role excluded from the union is an elementary witness only: every
   // union of this type must clear it rather than silently re-introduce it.
   if(rs.some(r=>{const ks=disjointUnions.get(r);return ks&&(ks.length!==roles.length||ks.some((k,i)=>k!==roles[i]));}))
     ports.find(x=>x.id===p.id)!.issues.push("inconsistent disjoint role schema");
   else if(safe){unionRanks.set(p,roles.length);unionRoles.set(p,roles);}
 }
 // Unary transport preserves its original interval; binary daughters are
 // physically adjacent. Therefore no derived interval can cross a token
 // absent from the union of ALL its potentially contributing lexical spans.
 // Paired deductions also take their output span from the true opening
 // demand. Only the authenticated source-tape certificate uses this bound.
 const coverWidths=new Map<P,number>();
 function coverWidth(p:P):number{const old=coverWidths.get(p);if(old!==undefined)return old;
   const todo=[p],seen=new Set<P>(),sources=new Set<P>();while(todo.length){
    const q=todo.pop()!;if(seen.has(q))continue;seen.add(q);if(lex.has(q))sources.add(q);
    for(const r of producers.get(q)??[])if(r.kind==="binary")todo.push(r.left,r.right);else todo.push(r.input);}
   const width=input!.coveredWidth(sources);coverWidths.set(p,width);return width;
 }
 function components<T>(nodes:Iterable<T>,next:(n:T)=>Iterable<T>):Map<T,number>{
   const order=new Map<T,number>(),low=new Map<T,number>(),of=new Map<T,number>(),open:T[]=[];let made=0;
   for(const root of nodes){if(order.has(root))continue;
     const enter=(n:T)=>{order.set(n,order.size);low.set(n,order.get(n)!);open.push(n);return {n,rest:[...next(n)],at:0};},calls=[enter(root)];
     while(calls.length){const call=calls[calls.length-1],{n}=call;
       if(call.at<call.rest.length){const q=call.rest[call.at++];
         if(!order.has(q))calls.push(enter(q));else if(!of.has(q))low.set(n,Math.min(low.get(n)!,order.get(q)!));continue;}
       calls.pop();if(calls.length){const up=calls[calls.length-1].n;low.set(up,Math.min(low.get(up)!,low.get(n)!));}
       if(low.get(n)===order.get(n)){let q:T;do{q=open.pop()!;of.set(q,made);}while(q!==n);made++;}
     }}
   return of;
 }
 const recursion=components(ps,p=>(producers.get(p)??[]).reduce<P[]>((all,r)=>all.concat(declaredOperands(r).operands),[]));
 // One operand without a bound settles a whole state. Ask those outside the
 // port's own recursion first, so an open state is known before the walk
 // fans out through every order of filling its other slots.
 const openFirst=(p:P,all:readonly Arrival[]):readonly Arrival[]=>{const first:Arrival[]=[],rest:Arrival[]=[];
   for(const a of all)(a.ds.some(([q,c])=>recursion.get(q)!==recursion.get(p)&&width(q,c)===null)?first:rest).push(a);
   return first.length?first.concat(rest):all;};
 const widths=new Map<number,Capacity|null>(),visiting=new Set<number>();
 // On one tape every width is capped by the original cover, so the width
 // equations have a least solution that upward iteration reaches. Each finite
 // derivation stays within it, and recursion needs no guess: the answer does
 // not depend on which state the proof happened to ask for first.
 type WidthState={tag:number;cap:number;own:number;rank:number;terms:number[][]};
 function solveWidths(p:P,f:Filters):number{
   const states=new Map<number,WidthState>(),users=new Map<number,Set<number>>(),todo:[P,Filters][]=[[p,f]];
   while(todo.length){const [q,c]=todo.pop()!,tag=filterId(q,c);if(states.has(tag)||widths.has(tag))continue;
     // A filter on the combined result is not a filter on each disjoint seed.
     const rank=unionRanks.get(q),seedFilter=rank===undefined?c:empty;
     const state:WidthState={tag,cap:coverWidth(q),own:lex.has(q)?input!.reads(q,seedFilter).width:0,rank:rank??1,terms:[]};states.set(tag,state);
     if(state.cap)for(const {r,ds:deps} of arrivals(q,seedFilter)){if(rank!==undefined&&disjointUnions.has(r))continue;
       state.terms.push(deps.map(([kid,cond])=>{const id=filterId(kid,cond);let of=users.get(id);if(!of)users.set(id,of=new Set());of.add(tag);todo.push([kid,cond]);return id;}));}}
   const value=new Map<number,number>(),at=(id:number)=>value.get(id)??(widths.get(id) as number|undefined)??0;
   const work=new Set(states.keys());
   for(const tag of work){work.delete(tag);const {cap:most,own,rank,terms}=states.get(tag)!;let max=own;
     for(const term of terms){let sum=0;for(const id of term){const w=at(id);if(!w){sum=0;break;}sum+=w;}if(sum>max)max=sum;}
     max=Math.min(most,max*rank);if(max>at(tag)){value.set(tag,max);for(const user of users.get(tag)??[])work.add(user);}}
   for(const tag of states.keys())widths.set(tag,at(tag));
   return at(filterId(p,f));
 }
 // A state without any constituent stays without one under further
 // conditions. A few contradictions account for nearly all such states, so
 // keep the conditions that made one impossible and test the others by them.
 const contradictions=new Map<P,Condition[][]>();
 const impossible=(p:P,f:Filters)=>{for(const cs of contradictions.get(p)??[])if(cs.every(c=>f.get(c.name)===c.value))return true;return false;};
 /** Do these conditions exclude every rule of the port, or pass on to an
  * operand that they exclude as well? A smallest constituent meeting them
  * would then need a smaller one, so there is none. Follows the recursion
  * with one such set for each port, and returns those sets. */
 function excluded(p:P,codes:readonly number[]):Map<P,Interned>|null{
   const assumed=new Map<P,Interned>([[p,internCodes(codes)]]);
   for(const [q,held] of assumed){if(lex.has(q)||unionRanks.has(q))return null;
     for(const r of producers.get(q)??[]){const ds=dependencies(r,held.filters);
       if(!ds||ds.some(([kid,c])=>impossible(kid,c)||assumed.has(kid)&&[...assumed.get(kid)!.filters].every(([k,v])=>c.get(k)===v)))continue;
       const next=ds.find(([kid])=>recursion.get(kid)===recursion.get(p)&&!assumed.has(kid));if(!next)return null;
       assumed.set(next[0],intern(next[1]));}}
   return assumed;
 }
 /** Learn from a state of zero width as few of its conditions as suffice.
  * A union is measured without its conditions, and so is a bare source. */
 function contradiction(p:P,f:Filters){
   let kept=intern(f).codes,found=excluded(p,kept);
   if(!found){found=new Map([[p,unionRanks.has(p)||!producers.get(p)?.length?intern(empty):intern(f)]]);}
   else for(const c of kept){const fewer=kept.filter(x=>x!==c),next=excluded(p,fewer);if(next){kept=fewer;found=next;}}
   for(const [q,held] of found){if(impossible(q,held.filters))continue;let known=contradictions.get(q);if(!known)contradictions.set(q,known=[]);
     known.push([...held.filters].map(([name,value])=>({name,value})));}
 }
 const width=(p:P,f:Filters=empty):Capacity|null=>{const tag=filterId(p,f);if(widths.has(tag))return widths.get(tag)!;if(input)return solveWidths(p,f);if(visiting.has(tag))return null;
   if(impossible(p,f)){widths.set(tag,0);return 0;}
   visiting.add(tag);const origin=shapes.get(p)?.lexical;let max:Capacity|null=lex.has(p)?(origin==="unit"?1:isVocabulary(origin)?origin.maxWidth:null):0;
   if(max!==null)for(const {r,ds:deps} of openFirst(p,arrivals(p,unionRanks.has(p)?empty:f))){if(max===null)break;if(unionRanks.has(p)&&disjointUnions.has(r))continue;
     // One operand of zero width decides the sum, so visit a recursive one last.
     let n:Capacity|null=0;for(const [q,cond] of deps.length===2&&deps[0][0]===p?[deps[1],deps[0]]:deps){const v=width(q,cond);if(v===0){n=0;break;}n=v===null||n===null?null:cap.add(n,v);}
     if(n===null)max=null;else max=cap.max(max,n);
   }if(max!==null&&unionRanks.has(p)){max=product([max,unionRanks.get(p)!]);}visiting.delete(tag);widths.set(tag,max);if(max===0)contradiction(p,f);return max;};
 // At a fixed start, each left reading determines exactly one start for
 // its adjacent right. Thus per-start incidence of a fixed production is
 // Lstart*Rstart, independent of both widths. At a fixed end the symmetric
 // argument reads right then left. Different productions are a sum, never
 // a user supplied cap; a cyclic/unproven side stays unknown.
 // Axis sets recur in every conditioned state as well: number them, and keep
 // what a condition set or a rule makes of each one.
 type Axes={readonly names:readonly string[];readonly left:Map<number,Axes>;readonly demands:Map<RegisteredRule,readonly Axes[]>;readonly known:[Map<number,Capacity|null>,Map<number,Capacity|null>];readonly open:[Set<number>,Set<number>]};
 const axisSets=new Map<string,Axes>();
 const axisSet=(names:Iterable<string>):Axes=>{const sorted=[...names].sort(),tag=JSON.stringify(sorted);let to=axisSets.get(tag);
   if(!to)axisSets.set(tag,to={names:sorted,left:new Map(),demands:new Map(),known:[new Map(),new Map()],open:[new Set(),new Set()]});return to;};
 const noAxes=axisSet([]);
 /** The axes that a condition set leaves free. */
 const freeAxes=(all:Axes,f:Filters):Axes=>{if(!f.size||!all.names.length)return all;const {id}=intern(f);let to=all.left.get(id);
   if(!to)all.left.set(id,to=all.names.some(k=>f.has(k))?axisSet(all.names.filter(k=>!f.has(k))):all);return to;};
 const fullAxes=(p:P)=>Object.keys(shapes.get(p)?.layout??{}),everyAxis=new Map<P,Axes>();
 const allAxes=(p:P):Axes=>{let to=everyAxis.get(p);if(!to)everyAxis.set(p,to=axisSet(fullAxes(p)));return to;};
 /** The operand axes that a rule's result shows on these axes of its own. */
 const demanded=(r:RegisteredRule,axes:Axes):readonly Axes[]=>{let to=axes.demands.get(r);if(to)return to;
   const {operands}=declaredOperands(r),plan=assignmentInfo.get(r);
   if(!plan||unionRanks.has(r.out))to=operands.map(allAxes);
   else{const sub=operands.map(()=>new Set<string>());
     for(const k of axes.names){const a=plan[k];if(a&&"from" in a)sub[a.from].add(a.name);else if(a&&"any" in a){sub[a.side].add(a.any[0]);sub[a.side].add(a.any[1]);}else if(a&&"meet" in a){sub[0].add(a.left);sub[1].add(a.right);}}
     to=sub.map(axisSet);}
   axes.demands.set(r,to);return to;};
 // Each original endpoint can license only the immutable headings actually
 // present there. When a whole tuple is carried unchanged (possibly through
 // a recursive valence or a transport), its number of readings is the
 // union of the originating lexical postings, not the sum of all paths.
 // A near daughter inherits the endpoint. A far daughter needs a finite
 // original displacement; recursive positive shifts do not qualify.
 // A semantic scalar (not an occurrence handle) may come exclusively from
 // a closed, immutable registry column. Copies and literal assignments,
 // even around a cycle, can never add any different scalar.
 const catalogBounds=new Map<P,Map<string,number|null>>();
 function catalogBound(p:P,k:string):number|null{
   if(shapes.get(p)?.layout[k]?.kind!=="scalar")return null;
   let memo=catalogBounds.get(p);if(!memo)catalogBounds.set(p,memo=new Map());if(memo.has(k))return memo.get(k)!;
   const agenda:[P,string][]=[[p,k]],seen=new Map<P,Set<string>>(),values=new Set<Literal>();
   const fail=()=>{memo!.set(k,null);return null;};
   while(agenda.length){const [q,key]=agenda.pop()!;let ks=seen.get(q);if(!ks)seen.set(q,ks=new Set());if(ks.has(key))continue;ks.add(key);
     if(lex.has(q)){const col=catalogColumn(q,key);if(!col)return fail();for(const v of col)values.add(v);}
     for(const r of producers.get(q)??[]){const a=assignmentInfo.get(r)?.[key];if(!a)return fail();
       if("literal" in a)values.add(a.literal);else if("from" in a)agenda.push([declaredOperands(r).operands[a.from],a.name]);else return fail();}
   }memo.set(k,values.size);return values.size;
 }
 const rootedCache=new Map<string,Capacity|null>(),fenceIds=new Map<object,number>();
 function fenceId(x:object|undefined){if(!x)return 0;const prior=fenceIds.get(x);if(prior)return prior;
   const id=fenceIds.size+1;fenceIds.set(x,id);return id;}
 // The fields a rooted reading still has to locate, in the order asked for.
 type Axis={field:string}|{literal:Literal};
 type Selection={readonly id:number;readonly axes:readonly Axis[];readonly settled:boolean;readonly through:Map<RegisteredRule,{readonly a:Selection;readonly carrier?:0|1}|null>};
 const selections=new Map<string,Selection>();
 function selection(axes:readonly Axis[]):Selection{const tag=JSON.stringify(axes.map(e=>"field" in e?[e.field]:e.literal));let to=selections.get(tag);
   if(!to)selections.set(tag,to={id:selections.size,axes,settled:axes.every(e=>"literal" in e),through:new Map()});return to;}
 /** The same selection read on the one operand that carries all of it. */
 function carried(a:Selection,r:RegisteredRule){const old=a.through.get(r);if(old!==undefined)return old;
   const plan=assignmentInfo.get(r),b:Axis[]=[];let carrier:0|1|undefined,whole=!!plan;
   if(plan)for(const e of a.axes){if("literal" in e){b.push(e);continue;}const x=plan[e.field];
     if(x&&"literal" in x)b.push({literal:x.literal});
     else if(!x||!("from" in x)||carrier!==undefined&&carrier!==x.from){whole=false;break;}
     else{carrier=x.from;b.push({field:x.name});}}
   const to=whole?{a:selection(b),carrier}:null;a.through.set(r,to);return to;}
 function rooted(p:P,f:Filters,start:boolean,keys:readonly string[],wanted?:object):Capacity|null{
   if(!keys.length)return 1;
   type Point={port:P;f:Filters;a:Selection;wanted?:object};
   const pointKey=(x:Point)=>filterId(x.port,x.f)+":"+x.a.id+":"+fenceId(x.wanted);
   const root:Point={port:p,f,a:selection(keys.map(field=>({field}))),wanted},rootTag=(start?"s":"e")+pointKey(root);
   if(rootedCache.has(rootTag))return rootedCache.get(rootTag)!;
   const next=[root],seen=new Set<string>();
   const edges:{from:string;to:string;shift:number}[]=[],sinks:{at:string;source:string;per:Capacity;literal:boolean}[]=[];
   let failed=false;
   while(next.length&&!failed){
     const current=next.pop()!,{port:q,f:condition,a}=current,tag=pointKey(current);if(seen.has(tag))continue;seen.add(tag);
     if(a.settled){sinks.push({at:tag,source:"literals:"+a.id,per:1,literal:true});continue;}
     if(lex.has(q)&&!current.wanted){
       const sh=shapes.get(q),v=sh?.lexical;let bound:Capacity|null=null;
       if(input){const facts=input.reads(q,condition);bound=start?facts.start:facts.end;}else if(isVocabulary(v))bound=start?v.perStart:v.perEnd;
       else if(v==="unit"&&sh){const parts:number[]=[];let ok=true;for(const e of a.axes)if("field" in e){
         const d=sh.layout[e.field];if(d.kind==="finite")parts.push(d.values.length);else if(d.kind!=="token"){ok=false;break;}}if(ok)bound=product(parts);}
       if(bound===null){failed=true;break;}sinks.push({at:tag,source:portNumbers.get(q)+":"+a.id,per:bound,literal:false});
     }
     for(const {r,ds} of arrivals(q,condition)){
       // Impossibility of either original daughter excludes this producer;
       // no pruning by score, and unknown widths remain fully eligible.
       if(input&&ds.some(([kid,v])=>width(kid,v)===0))continue;
       const near=r.kind==="binary"&&!start?1:0,read=carried(a,r);if(!read){failed=true;break;}
       const side=read.carrier??near,other=side!==near?width(ds[near][0],ds[near][1]):0;
       // A far owner needs a proved local *physical* displacement. Unique
       // readings per split alone are not a bound on their source distance.
       if(typeof other!=="number"||!Number.isSafeInteger(other)){failed=true;break;}
       // Count only roots that can coexist with the required variable
       // boundary. A fixed-only prefixed producer remains in the finite
       // width cohort; it cannot donate another shifted source here.
       let need=current.wanted;
       if(need){
        if((r.fromRegion?.mode===(start?"suffix":"prefix")&&(r.fromRegion.region===need||start&&r.fromRegion.region.endFences.indexOf(need)>=0)) || (need===absoluteFence && (start?r.atEnd:r.atStart)))need=undefined;
        else {
          const reaching=ds.map(([v,c])=>footprint(v,c,start)?.pivots.has(need!));
          if(!reaching.some(Boolean))continue;
          if(reaching.some((yes,j)=>yes&&j!==side))need=undefined;
        }
       }
       const child={port:ds[side][0],f:ds[side][1],a:read.a,wanted:need};edges.push({from:tag,to:pointKey(child),shift:other});next.push(child);
     }
   }
   // Positive cycles mean a physically remote original may have migrated an
   // arbitrary distance, even though each *step* has width one. Zero-shift
   // cycles simply transport the same original evidence. Propagate maximum
   // possible original displacement per conditioned equation, NOT paths.
   const longest=new Map<string,number>([[pointKey(root),0]]);
   if(!failed)for(let pass=0;pass<seen.size;pass++){
     let changed=false;for(const e of edges){const d=longest.get(e.from);if(d===undefined)continue;
       const x=d+e.shift;if(!Number.isSafeInteger(x)){failed=true;break;}
       if(x>(longest.get(e.to)??-1)){longest.set(e.to,x);changed=true;}}
     if(failed||!changed)break;if(pass+1===seen.size){failed=true;break;}
   }
   const sources=new Map<string,Capacity>();
   if(!failed)for(const h of sinks){const n=h.literal?h.per:product([h.per,cap.add(1,longest.get(h.at)!)]);sources.set(h.source,cap.max(sources.get(h.source)??0,n));}
   let total:Capacity=0;for(const v of sources.values())total=cap.add(total,v);
   const value=failed?null:total;rootedCache.set(rootTag,value);return value;
 }
 // The outer boundary of a nonnullable constituent is an actual first
 // or last lexical endpoint of some original reachable daughter. Project
 // only that one coordinate from each registered production. This is graph
 // reachability over finite slot filters, not a chart of possible intervals.
 const pointCache=new Map<string,ReadonlySet<number>>();
 function originalPointSet(p:P,f:Filters,left:boolean):ReadonlySet<number>{
   if(!input)throw Error("Original endpoints need the actual lexical tape");
   const tag=(left?"L":"R")+filterId(p,f),old=pointCache.get(tag);if(old!==undefined)return old;
   const positions=new Set<number>(),seen=new Set<number>(),todo:[P,Filters][]=[[p,f]];
   while(todo.length){const [q,c]=todo.pop()!,id=filterId(q,c);if(seen.has(id))continue;seen.add(id);
     // A combined role filter can be true of the union without being
     // true of either original seed that supplies its outer endpoint.
     const seeds=unionRanks.has(q)?empty:c;
     if(lex.has(q))input.endpoints(q,seeds,left,positions);
     for(const {ds} of arrivals(q,seeds)){
       // Disjoint self-daughters should not erase a requested false role:
       // relaxing all filters is conservative. No history/role guessing.
       if(ds.length===2&&width(ds[left?1:0][0],ds[left?1:0][1])===0)continue;
       const [kid,cond]=ds.length===2&&!left?ds[1]:ds[0];todo.push([kid,cond]);
     }
   }pointCache.set(tag,positions);return positions;
 }
 function originalPoints(p:P,f:Filters,left:boolean){return originalPointSet(p,f,left).size;}
 // A binary producer needs a shared physical split. If even the two
 // projected supersets of original endpoints do not intersect, no pair of
 // readings can contribute. An intersection is only a possibility: it never
 // installs an edge or grants a smaller positive posting multiplicity.
 function possibleSeam(l:readonly [P,Filters],r:readonly [P,Filters]){
   const ends=originalPointSet(l[0],l[1],false),starts=originalPointSet(r[0],r[1],true);
   const [small,large]=ends.size<=starts.size?[ends,starts]:[starts,ends];
   for(const boundary of small)if(large.has(boundary))return true;
   return false;
 }
 // A disjoint finite-feature term is a sequence of nonempty original atoms.
 // Many bracketings or orders can land at the SAME (end, live feature set).
 // Count that state once. One genuinely variable-width atom may occur if
 // every pair of variable seed kinds shares an occupied slot. All other
 // atoms spend one distinct occupied slot and have a proven width.
 // For N coordinates and P original variable (pivot) atoms, if B is the
 // fixedOnlyPerEndpoint bound and G=statesPerOriginal, this port holds
 // <= N*B + P*G live states. Its indexed disjoint join sees no pivot/pivot
 // row, so attempts <= N*B^2 + 2*P*G*B (use max B,G over directions).
 // The support-set index does <= K comparisons in each observed mask pair
 // per split; it never allocates all theoretical masks. The independent
 // sourceCertificate tightens this proof before joining the original tape.
 const workEnvelope=new Map<P,{sourceSafeRows:number;sourceIntervals:number;sourceSteps:number}>();
 const unionEvidence=new Map<string,DisjointExtentEvidence>();
 // A nonrecursive fixed-width prefix/suffix can wrap an authentic
 // closed component (e.g. an overt plural heading and its closing noun).
 // Under actual filtered productions this remains bounded at both ends;
 // neither an arbitrary functional callback nor an open substring qualifies.
 const boxUsers=new Map<P,PhysicalBoxes>();for(const r of g.phraseRules){const b=boxedUnions.get(r);if(b)boxUsers.set(r.out,b);}
 const exactBoxes=new Map<PhysicalBoxes,Map<number,boolean>>(),checkingBox=new Set<number>();
 function exactBox(q:P,f:Filters,box:PhysicalBoxes):boolean{
   const tag=filterId(q,f);let memo=exactBoxes.get(box);if(!memo)exactBoxes.set(box,memo=new Map());if(memo.has(tag))return memo.get(tag)!;
   if(checkingBox.has(tag)||lex.has(q))return false;checkingBox.add(tag);
   let seen=false,yes=true;for(const {r,ds} of arrivals(q,f)){seen=true;
     const matched=pairedRelations.get(r);if(matched){if(matched.boxes!==box){yes=false;break;}continue;}
     if(r.kind!=="unary"||ds.length!==1||!exactBox(ds[0][0],ds[0][1],box)){yes=false;break;}
   }
   checkingBox.delete(tag);memo.set(tag,seen&&yes);return seen&&yes;
 }
 function disjointEndpointBound(p:P,f:Filters,start:boolean,axes:readonly string[]):Capacity|null{
   if(lex.has(p))return null;
   const fields=fullAxes(p),keys=unionRoles.get(p)!,originalOnly=fields.filter(k=>keys.indexOf(k)<0);
   const observingOriginal=originalOnly.some(k=>axes.indexOf(k)>=0||f.get(k)===true);
   let extra:Capacity=0,extraEitherWidth:Capacity|null=0;
   const seeds:{source:string;roles:string[];width:Capacity|null;count:Capacity|null;sealed:boolean;terminalPoints?:ReadonlySet<number>;initialPoints?:ReadonlySet<number>}[]=[];
   for(const r of producers.get(p)??[]){if(disjointUnions.has(r))continue;
     const plan=assignmentInfo.get(r);if(!plan)return null;
     const roles:string[]=[];for(const k of keys){const a=plan[k];if(!a||!("literal" in a))return null;if(a.literal===true)roles.push(k);}
     if(!roles.length)return null;
     if(roles.some(k=>f.get(k)===false))continue;
     const ds=dependencies(r,empty);if(!ds)continue;
     let w:Capacity|null=0,d:Capacity|null=1;for(const [q,c] of ds){const qw=width(q,c),qd=density(q,c,start,noAxes);
       w=qw===null||w===null?null:cap.add(w,qw);d=qd===null||d===null?null:product([d,qd]);}
     let terminalPoints:ReadonlySet<number>|undefined,initialPoints:ReadonlySet<number>|undefined;if(input&&ds.length){
       const [last,cond]=ds[start?ds.length-1:0],[first,fc]=ds[start?0:ds.length-1];
       terminalPoints=originalPointSet(last,cond,!start);initialPoints=originalPointSet(first,fc,start);
       d=d===null?terminalPoints.size:cap.min(d,terminalPoints.size);}
     const lens=ds[0],box=boxUsers.get(p),sealed=!!box&&r.kind==="unary"&&exactBox(lens[0],lens[1],box);
     if(observingOriginal){
       // Only a seed can exhibit a nonfalse original-only field. At a
       // fixed endpoint its completely literal selection has no more rows
       // than its authentic incidence or possible opposite coordinates.
       let exceptional=false;for(const k of originalOnly){const q=plan[k];
         if(!q||!("literal" in q))return null;if(q.literal===true)exceptional=true;}
       if(exceptional){const nm=w===null?d:d===null?w:cap.min(w,d);if(nm===null)return null;extra=cap.add(extra,nm);
           extraEitherWidth=w===null||extraEitherWidth===null?null:cap.add(extraEitherWidth,w);}
     }
     if(w!==0&&d!==0)seeds.push({source:r.id,roles,width:sealed?1:staticPivots?.has(r.id)?null:w,count:d,sealed,terminalPoints,initialPoints});
   }
   const variable=seeds.filter(s=>s.width===null),sealed=seeds.filter(s=>s.sealed),finite=seeds.filter(s=>s.width!==null);
   // A complete physical child is one coordinate step on its parent's
   // ribbon, including when an ordinary group inside the child used a
   // variable pivot. Charge this step to one of its occupied roles.
   if(sealed.length)for(const s of variable)finite.push({...s,width:1});
   for(const a of variable)if(variable.some(b=>!a.roles.some(k=>b.roles.indexOf(k)>=0)))return null;
   // A seed with multiple occupied slots is charged once, to an actual
   // occupied slot. No two admissible leaves can share that account.
   const weights=(blocked:readonly string[])=>{
     const ws=new Map<string,Capacity>();for(const a of finite){if(a.roles.some(k=>blocked.indexOf(k)>=0))continue;
       const k=a.roles[0];ws.set(k,cap.max(ws.get(k)??0,a.width!));}return ws;};
   const sum=(ws:Map<string,Capacity>)=>{let v:Capacity=0;for(const w of ws.values())v=cap.add(v,w);return v;};
   const all=weights([]),W=sum(all);
   // For a projected configuration, mandatory/unobservable slots may all
   // contribute. Optional visible slots contribute only when present. Sum
   // first and second moments symbolically, without enumerating 2^K masks.
   const moments=(ws:Map<string,Capacity>,occupied:readonly string[],values:Set<string>)=>{
     let n:Capacity=1,w:Capacity=0,tri:Capacity=1;
     for(const k of keys){if(occupied.indexOf(k)>=0||f.get(k)===false||!values.has(k))continue;
       const x=ws.get(k)??0,optional=axes.indexOf(k)>=0&&f.get(k)!==true;
       const step=typeof x==="number"&&Number.isSafeInteger(x*(x+3)/2)?x*(x+3)/2:product([cap.add(x,2),cap.add(x,2)]);
       const moreTri=cap.add(tri,cap.add(product([x,w]),product([step,n])));
       const moreW=cap.add(w,product([n,x]));
       if(optional){tri=cap.add(tri,moreTri);w=cap.add(w,moreW);n=product([n,2]);}
       else {tri=moreTri;w=moreW;}
     }return {n,w,tri};};
   const values=(ss:typeof seeds)=>new Set(ss.reduce<string[]>((a,s)=>a.concat(s.roles),[]));
   const fixedOnlyPerEndpoint=moments(all,[],values(finite)).w;let total:Capacity|null=fixedOnlyPerEndpoint;
   const varEvidence:DisjointExtentEvidence["variableAtoms"]=[];
   for(const pivot of variable){const neighbor=weights(pivot.roles),v=values(finite.filter(b=>!b.roles.some(k=>pivot.roles.indexOf(k)>=0)));
     const Q=moments(neighbor,pivot.roles,v);varEvidence.push({source:pivot.source,roles:pivot.roles,atEndpoint:pivot.count,neighborWidth:sum(neighbor),statesPerOriginal:Q.tri,statesAtOneEndpoint:cap.add(Q.n,Q.w)});
     // If the prefix shifts d genuine tokens, at most W-d remain for
     // the suffix. Thus at most (W+1)(W+2)/2 placements per actual pivot
     // occurrence; oriented density bounds its possible readings at each d.
     if(total!==null){if(pivot.count===null)total=null;else total=cap.add(total,product([pivot.count,Q.tri]));}
   }
   // On a properly nested original scope forest there are at most two
   // admissible ribbons per oriented endpoint: its nearest strict enclosing
   // pair and (if present) the one original pair beginning/ending exactly
   // there. Extending past any nearer strict enclosure would straddle it.
   // Within one ribbon raw finite source widths never grow; a closed child
   // is ONE step. No independent multiplier per sealed role or nesting depth.
   if(sealed.length){if(total!==null)total=product([total,2]);}
   // Every selected final endpoint is admitted by one original source
   // leaf of one genuinely available role. A sealed series does not add
   // new coordinates. Count these endpoints times *reachable* masks,
   // not all masks of an installation whose source atoms are absent.
   if(input&&seeds.length){let configurations:Capacity=1;for(const k of values(seeds))if(axes.indexOf(k)>=0&&!f.has(k))configurations=product([2,configurations]);
     if(axes.length===fields.length&&!f.size&&typeof configurations==="number")configurations--;
     let extent:Capacity=cap.min(coverWidth(p),originalPoints(p,f,!start));
     // Pick any actually occupied role K. If the final seed carries K,
     // the nearer end of that seed is either the requested starting
     // coordinate or an original end of a NON-K seed, since no role can
     // occur twice. Otherwise the final endpoint itself is a NON-K end.
     // E <= M + (M+1)D, M=number of genuine possible NON-K tape
     // endpoints, D=oriented local postings of seeds carrying K. Mirror
     // at the opposite end. One long homogeneous list does not introduce
     // N additional endpoints at every independent calendar/limit.
     for(const k of values(seeds)){const other=new Set<number>();for(const s of seeds)if(s.roles.indexOf(k)<0)
       for(const x of s.terminalPoints!)other.add(x);
       let bound:Capacity|null=other.size;for(const s of seeds)if(s.roles.indexOf(k)>=0){
         if(s.count===null){bound=null;break;}let adjacent=0;for(const x of other)if(s.initialPoints!.has(x))adjacent++;
         bound=cap.add(bound!,product([adjacent+1,s.count]));}
       if(bound!==null)extent=cap.min(extent,bound);
     }
     const physical=product([extent,configurations]);
     total=total===null?physical:cap.min(total,physical);
   }
   if(input&&start&&!f.size&&axes.length===fields.length&&typeof W==="number"&&Number.isSafeInteger(W)&&!workEnvelope.has(p)){
    const roleStarts=seeds.filter(s=>variable.indexOf(s)<0).map(s=>({width:typeof s.width==="number"?s.width:W,roles:s.roles,begins:s.initialPoints!,ends:s.terminalPoints!}));
    const actual=localMaskEnvelope(input.tokens,input.ribbons(boxUsers.get(p)),W,roleStarts,variable.map(s=>s.roles));
    if(actual&&typeof extraEitherWidth==="number"&&Number.isSafeInteger(Math.max(actual.start,actual.end)+extraEitherWidth))workEnvelope.set(p,{sourceSafeRows:Math.max(actual.start,actual.end)+extraEitherWidth,sourceIntervals:actual.intervals,sourceSteps:actual.steps});
   }
   if(total!==null)total=cap.add(total,extra);
   if(!f.size&&axes.length===fields.length){let C:Capacity=0;for(const k of values(seeds))C=cap.add(product([2,C]),1);
     unionEvidence.set(p.id+(start?"+":"-"),{port:p.id,direction:start?"start":"end",...(total===null?{}:{allStatesAtEndpoint:total}),fixedWidth:W,nonemptyConfigurations:C,fixedOnlyPerEndpoint:cap.add(sealed.length?product([2,fixedOnlyPerEndpoint]):fixedOnlyPerEndpoint,extra),variableAtoms:sealed.length?varEvidence.map(v=>({...v,statesPerOriginal:product([2,v.statesPerOriginal]),statesAtOneEndpoint:product([2,v.statesAtOneEndpoint])})):varEvidence,...(sealed.length?{extentUnit:"physical-enclosure-ribbon" as const,domainsAtEndpoint:2,sealedSeries:sealed.map(s=>({source:s.source,roles:s.roles,atEndpoint:s.count!}))}:{}),
       supportIndex:{activeSlots:keys.length,maxCommonChecksAtFrozenSplit:C,
         maxColdWordReadsAtFrozenSplit:product([C,keys.length,typeof C==="number"?Math.ceil(C/32):C]),
         maxWordReadsAtInterleavedSplit:product([C,C,keys.length])}});}
   return total;
 }
 // One authenticated regional boundary can be arbitrarily far without
 // offering every intervening endpoint. Enumerate finite-valence geometry,
 // not derivations or input tokens. An unproved pivot or repeated crossings
 // of two unrelated unbounded boundaries are deliberately not this proof.
 const fencedExtentEvidence:FencedExtentEvidence[]=[];
 const floatingCache=new Map<string,Footprint|null>(),floatingStack=new Set<string>();
 const absoluteFence={}; // one fixed terminal over the physical tape
 function footprint(p:P,f:Filters,start:boolean):Footprint|null{
  const w=width(p,f);if(typeof w==="number")return physicalWidth(w);
  const id=(start?"+":"-")+filterId(p,f);
  if(floatingCache.has(id))return floatingCache.get(id)!;if(floatingStack.has(id)||lex.has(p)||unionRanks.has(p))return null;
  floatingStack.add(id);let total:Footprint|null=physicalWidth(0);
  for(const {r,ds:deps} of arrivals(p,f)){
   const region=r.fromRegion?.mode===(start?"suffix":"prefix")?r.fromRegion.region:undefined;
   if(region|| (start?r.atEnd:r.atStart)){include(total,onePhysicalFence(region??absoluteFence));if(start&&region)for(const e of region.endFences)include(total,onePhysicalFence(e));continue;}
   if(deps.some(([q,c])=>width(q,c)===0))continue;
   const parts=deps.map(([q,c])=>footprint(q,c,start));
   if(parts.some(part=>!part)){total=null;break;}
   const b=parts.length===1?parts[0]:start?concatenate(parts[0]!,parts[1]!):concatenate(parts[1]!,parts[0]!);
   if(!b){total=null;break;}include(total,b);
  }
  floatingStack.delete(id);floatingCache.set(id,total);return total;
 }
 // Count projected live results, not every possible producing proof. At a
 // fixed initial endpoint two equal (end, surviving slots) prefixes have
 // the same set of *possible* adjacent extensions after forgetting any
 // hidden admission constraints. This over-approximation never loses a
 // legitimate continuation; full input axes remain counted at each join.
 function density(p:P,f:Filters,start:boolean,keep:Axes=allAxes(p)):Capacity|null{
   const free=freeAxes(keep,f),axes=free.names,densities=free.known[start?0:1],densityStack=free.open[start?0:1],tag=filterId(p,f);
   const old=densities.get(tag);if(old!==undefined)return old;if(densityStack.has(tag))return null;
   densityStack.add(tag);const shape=shapes.get(p),w=width(p,f),u=unionRanks.get(p);
   // No constituent can exist if its certified maximum width is zero.
   if(w===0){densityStack.delete(tag);densities.set(tag,0);return 0;}
   let geometry:Capacity|null=input?originalPoints(p,f,!start):w;
   if(input&&w!==null)geometry=cap.min(geometry!,w);
   if(geometry!==null)for(const k of axes){const d=shape?.layout[k];
     if(d?.kind==="finite")geometry=product([geometry,choices(p,k,d.values)]);
     else if(d?.kind==="token")geometry=product([geometry,w??input!.tokens]);else{geometry=null;break;}}
   if(w!==null){const originalAxes=axes.filter(k=>shape?.layout[k]?.kind!=="finite");
     const joint=rooted(p,f,start,axes);if(joint!==null){const n=product([w,joint]);geometry=geometry===null?n:cap.min(geometry,n);}
     else if(originalAxes.length){const orig=rooted(p,f,start,originalAxes);
       if(orig!==null){const n=product([w,orig,...axes.filter(k=>shape?.layout[k]?.kind==="finite").map(k=>choices(p,k,(shape!.layout[k] as {values:readonly unknown[]}).values))]);
         geometry=geometry===null?n:cap.min(geometry,n);}}
   }
   // Remove exactly the empty tuple only if every registered seed or
   // non-union production guarantees at least one occupied slot.
   if(geometry!==null&&u&&u===fullAxes(p).length&&axes.length===fullAxes(p).length&&!f.size&&typeof w==="number"&&
     !lex.has(p)&&(producers.get(p)??[]).every(r=>disjointUnions.has(r)||Object.keys(assignmentInfo.get(r)??{}).some(k=>{const a=assignmentInfo.get(r)![k];return "literal" in a&&a.literal===true;})))
     {let masks:Capacity=0;for(let i=0;i<u;i++)masks=cap.add(product([masks,2]),1);geometry=cap.min(geometry,product([w,masks]));}
   let n:Capacity|null=0;
   if(lex.has(p)){
     if(input){const a=input.reads(p,u?empty:f);n=start?a.start:a.end;}else if(isVocabulary(shape?.lexical))n=start?shape.lexical.perStart:shape.lexical.perEnd;
     else if(shape?.lexical==="unit"){
       const fs:number[]=[];for(const k of axes){const d=shape.layout[k];if(d.kind==="token")continue;
         if(d.kind!=="finite"){n=null;break;}fs.push(d.values.length);}
       if(n!==null)n=product(fs);
     }else n=null;
   }
   // Two unary arms of an exhaustive or partial finite classifier may
   // project different literals from the SAME original daughter. When their
   // accepted values are disjoint, each (extent, retained daughter fields,
   // discriminator) can produce at most one projected parent.
   type Part={q:P;c:Filters;field:string;accepted:Set<KeyPart>;axes:Set<string>;count:number;disjoint:boolean;sum:Capacity};
   let partitions:Map<string,Part>|undefined;
   // A producer's orientation fixes a physical source endpoint in its near
   // daughter. A raw numeral/unit and an introduced one can coexist on a
   // tape without both starting at one coordinate. For incidence-only
   // queries, sum only producers that can actually share that coordinate.
   // Their endpoint sets are supersets; overlap never proves a legal join.
   let incidenceArms=input&&!axes.length&&!u&&!lex.has(p)&&(producers.get(p)?.length??0)>1
     ? [] as {q:P;c:Filters;size:Capacity}[]:undefined;
   if(n!==null)for(const {r,ds} of openFirst(p,arrivals(p,u?empty:f))){if(n===null)break;if(u&&disjointUnions.has(r)||ds.some(([q,c])=>width(q,c)===0))continue;
     const plan=assignmentInfo.get(r),sub=demanded(r,free);
     // A producer's own original scope gives at most one far endpoint
     // at this fixed split, even when other producers of the SAME port
     // are ordinary bounded local terms. One unioned semantic role needn't
     // become a separate attachment rule per licensed source of evidence.
     const single=start?(r.atEnd||r.fromRegion?.mode==="suffix"):
       (r.atStart||r.fromBoundary||r.fromRegion?.mode==="prefix"||r.fromRegion?.mode==="enclosedPrefix");
     let scoped:Capacity|null=null;if(single){let finite:Capacity=start&&r.fromRegion?1+r.fromRegion.region.ends.length:1,possible=true;
       // Count tuples actually permitted by THIS equation. Literals
       // are singletons, and two projections of the same operand field
       // are one axis. Equal field names on different daughters are not.
       const copied=ds.map(()=>new Set<string>());
       for(const k of axes){const a=plan?.[k];if(a&&"literal" in a)continue;
        if(a&&"from" in a){if(ds[a.from][1].has(a.name)||copied[a.from].has(a.name))continue;copied[a.from].add(a.name);}
        const d=shape?.layout[k],from=a&&"from" in a?shapes.get(ds[a.from][0])?.layout[a.name]:undefined;
        const bound=d?.kind==="finite"?(a&&"from" in a&&from?.kind==="finite"?Math.min(choices(p,k,d.values),choices(ds[a.from][0],a.name,from.values)):choices(p,k,d.values)):(rooted(p,f,start,[k])??rooted(p,f,!start,[k])??catalogBound(p,k));
        if(bound===null){possible=false;break;}finite=product([finite,bound]);}
       if(possible)scoped=finite;
     }
     let v:Capacity|null=1;if(scoped!==1)for(let i=0;i<ds.length;i++){const [q,c]=ds[i],m=density(q,c,start,sub[i]);if(m===null){v=null;break;}v=product([v,m]);}
     const pair=pairedRelations.get(r);if(pair&&r.kind==="unary"){
       const loc=shapes.get(start?r.input:pair.reverse)?.lexical;if(isVocabulary(loc)){
        const n=start?loc.perStart:loc.perEnd;if(n!==null){let sz:Capacity=n;for(const k of axes){const d=shape?.layout[k];if(d?.kind!=="finite"){sz=null as any;break;}sz=product([sz,choices(p,k,d.values)]);}
           if(sz!==null)v=v===null?sz:cap.min(v,sz);}}}
     if(scoped!==null)v=v===null?scoped:cap.min(v,scoped);
     if(input&&v!==0&&ds.length===2&&!possibleSeam(ds[0],ds[1]))continue;
     if(incidenceArms&&v!==0){if(pair||v===null||r.kind==="observe")incidenceArms=undefined;
       else{const [q,c]=ds[start?0:ds.length-1];incidenceArms.push({q,c,size:v});}}
     if(input&&v!==null&&v!==0&&!u&&r.kind==="unary"&&!pair&&plan){
       const selected=r.requires?.find(x=>x.kind==="oneOf"&&x.field.port===r.input);
       const field=selected&&slotNames.get(selected.field);
       if(selected?.kind==="oneOf"&&field&&shapes.get(r.input)?.layout[field]?.kind==="finite"){
         const [q,c]=ds[0],key=filterId(q,c)+":"+field;
         const groups=partitions??(partitions=new Map());let part=groups.get(key);
         if(!part)groups.set(key,part={q,c,field,accepted:new Set(),axes:new Set([field]),count:0,disjoint:true,sum:0});
         for(const label of new Set(selected.values)){if(part.accepted.has(label))part.disjoint=false;part.accepted.add(label);}
         for(const axis of sub[0].names)part.axes.add(axis);part.sum=cap.add(part.sum,v);part.count++;continue;
       }
     }
     n=v===null?null:cap.add(n,v);
   }
   if(n!==null&&partitions)for(const part of partitions.values()){
     const shared=part.count>1&&part.disjoint?density(part.q,part.c,start,axisSet(part.axes)):null;
     n=cap.add(n,shared===null?part.sum:cap.min(part.sum,shared));
   }
   if(n!==null&&incidenceArms&&incidenceArms.length>1){const at=new Map<number,Capacity>();let max:Capacity=0;
     for(const a of incidenceArms)for(const i of originalPointSet(a.q,a.c,start)){const v=cap.add(at.get(i)??0,a.size);at.set(i,v);max=cap.max(max,v);}
     n=cap.min(n,max);
   }
   if(n!==null&&u){const base=n;n=0;let power:Capacity=1;for(let j=0;j<u;j++){power=product([power,base]);n=cap.add(n,power);}}
   if(u){const points=disjointEndpointBound(p,f,start,axes);if(points!==null)n=n===null?points:cap.min(n,points);}
   if(geometry!==null)n=n===null?geometry:cap.min(geometry,n);
   densityStack.delete(tag);densities.set(tag,n);return n;
 }
 // A lexical partition has exactly one preceding boundary for any end.
 // A port fed by several such declarations has <= number of distinct
 // declared partitions (+ root, if used) admissible starts per fixed end.
 const localStartCount=new Map<P,number>(),localEndCount=new Map<P,number>(),localRegionPopulation=new Set<P>();for(const p of ps){
   const rs=producers.get(p)??[];if(lex.has(p)||!rs.length)continue;
   if(rs.every(r=>r.atStart||r.fromBoundary||r.fromRegion))localRegionPopulation.add(p);
   if(rs.every(r=>r.atEnd||r.fromRegion?.mode==="suffix")){const es=new Set<object|null>();for(const r of rs){
     if(r.atEnd){es.add(null);continue;}const w=r.fromRegion!.region;es.add(w);for(const e of w.endFences)es.add(e);}
    localEndCount.set(p,es.size);}
    if(rs.every(r=>r.fromBoundary||r.atStart||r.fromRegion?.mode==="prefix"||r.fromRegion?.mode==="enclosedPrefix"))
     localStartCount.set(p,new Set(rs.map(r=>r.atStart?null:r.fromBoundary??r.fromRegion?.region)).size);
 }
 const cycle=new Set<string>(),color=new Map<P,number>(),path:P[]=[];
 const visit=(p:P)=>{if(color.get(p)===2)return;if(color.get(p)===1){for(const q of path.slice(path.indexOf(p)))cycle.add(q.id);return;}
   color.set(p,1);path.push(p);for(const r of producers.get(p)??[])if(r.kind!=="binary")visit(r.input);path.pop();color.set(p,2);};
 for(const p of ps)visit(p);
 // A demanded series is a sequence of positively evidenced grammar terms,
 // never a shortcut that turns an uncoded partition into a coded constituent.
 const originalSeriesReads=new Map<number,boolean>();
 function solelyOriginal(p:P,f:Filters,seen=new Set<number>()):boolean{
  const k=filterId(p,f);if(originalSeriesReads.has(k))return originalSeriesReads.get(k)!;if(seen.has(k))return true;
  if(opaqueCoverageSource(shapes.get(p)?.lexical))return false;
  seen.add(k);let genuine=true;for(const r of producers.get(p)??[]){const ds=dependencies(r,f);if(!ds)continue;
    if(ds.some(([q,c])=>!solelyOriginal(q,c,seen))){genuine=false;break;}}
  seen.delete(k);if(!genuine||seen.size===0)originalSeriesReads.set(k,genuine);return genuine;
 }
 let badEnd:string|undefined;const endInputs=new Set<P>();
 for(const r of g.phraseRules)if(r.fromRegion?.mode==="suffix")for(const p of r.fromRegion.region.ends)endInputs.add(p);
 try{originalEndDeductions(g.phraseRules,endInputs,lex);for(const p of endInputs){const w=width(p,empty);
  if(w===null||!shapes.has(p))throw TypeError("Exterior site needs a finite original source neighborhood: "+p.id);
  if(lex.has(p)){
   const v=shapes.get(p)?.lexical;
   // Only a physical positive terminal with bounded recognition, projection
   // and incidence can nominate an end. Every derived alternative of a
   // mixed port must independently have a genuine original-source ancestry.
   if(!isVocabulary(v)||!declaredSourceWork(p)||v.maxWidth===null||v.perStart===null||v.perEnd===null||!solelyOriginal(p,empty))
    throw TypeError("Exterior lexical site needs an authenticated bounded original source: "+p.id);
  }}}
 catch(e){badEnd=String(e);}
 let invalidSeries:string|undefined;try{pairedStrata(g.phraseRules);}catch(e){invalidSeries=String(e);}
 const rows=g.phraseRules.map(r=>{const issues:string[]=[],row:Row={id:r.id,issues};
   const box=boxedUnions.get(r),seam=r.kind==="binary"?r.withoutEnclosureSeam:undefined,sourceBox=box??seam;if(sourceBox){const l=shapes.get(sourceBox.opening)?.lexical,h=shapes.get(sourceBox.closing)?.lexical;
    if(!originalBoxes(sourceBox)||lex.has(r.out)||!lex.has(sourceBox.opening)||!lex.has(sourceBox.closing)||producers.has(sourceBox.opening)||producers.has(sourceBox.closing)||!isVocabulary(l)||!isVocabulary(h)||sourceWork(l)?.basis!=="indexed-original-endpoints"||sourceWork(h)?.basis!=="indexed-original-endpoints"||l.perStart!==1||h.perEnd!==1)
      issues.push("contracted original enclosures require a derived-only result and a functional authentic opening and closing source");
    if(box&&(producers.get(r.out)??[]).some(z=>boxedUnions.has(z)&&boxedUnions.get(z)!==box))issues.push("conflicting scope geometry on disjoint port");}
   const pair=pairedRelations.get(r);if(pair){const spec=r.kind!=="binary"?shapes.get(r.input)?.lexical:undefined,second=shapes.get(pair.reverse)?.lexical,target=shapes.get(pair.stem)?.layout[pair.stemKey];
    if(invalidSeries||r.kind!=="unary"||(producers.get(r.input)?.length??0)>0||(producers.get(pair.reverse)?.length??0)>0||!lex.has(r.input)||!isVocabulary(spec)||sourceWork(spec)?.basis!=="indexed-original-endpoints"||spec.perStart===null||!lex.has(pair.reverse)||!isVocabulary(second)||sourceWork(second)?.basis!=="indexed-original-endpoints"||second.perEnd===null)
      issues.push(invalidSeries??"series requires one authentic original pair per oriented demand; unrestricted all-pairs is uncertified");
    const selected=new Map([[pair.stemKey,pair.value]]),sw=width(pair.stem,selected),lw=width(pair.link),sp=density(pair.stem,selected,true),lp=density(pair.link,empty,true);
    if(!ps.has(pair.stem)||!ps.has(pair.link)||target?.kind!=="finite"||target.values.indexOf(pair.value)<0||sw===null||lw===null||sp===null||lp===null)
      issues.push("series requires installed finite-width stems and connectors with certified original posting multiplicity for a bounded source seam");
    else if(!solelyOriginal(pair.stem,selected)||!solelyOriginal(pair.link,empty))issues.push("demanded series must not promote an unanalysed original partition");
    else if(isVocabulary(spec)&&isVocabulary(second)&&spec.perStart!==null&&second.perEnd!==null)row.series={stemWidth:String(sw),stemPerStart:String(sp),linkWidth:String(lw),linkPerStart:String(lp),demandsPerStart:spec.perStart,demandsPerEnd:second.perEnd};
   } const sc=comparisonCosts.get(r);if(sc!==undefined)row.scalarSteps=sc;const fc=finiteExclusionCosts.get(r);if(fc!==undefined)row.finiteExclusionSteps=fc;
   if(r.fromRegion?.region.following){const d=shapes.get(r.fromRegion.region.boundary)?.lexical;
    if(producers.has(r.fromRegion.region.boundary)||!(d==="unit"||isVocabulary(d)&&d.maxWidth===1))issues.push("Following region requires an original unit seam");}
   if(badEnd&&r.fromRegion?.region.ends.length)issues.push(badEnd);
   if(r.fromRegion&&(!genuineRegion(r.fromRegion)||[r.fromRegion.region.boundary,...r.fromRegion.region.enclosures,...r.fromRegion.region.starts,...r.fromRegion.region.startsAfter].some(p=>!lex.has(p)||!shapes.has(p))))issues.push("scope must derive only from registered original lexical enclosures");
   if(r.fromBoundary&&(!lex.has(r.fromBoundary)||!shapes.has(r.fromBoundary)))issues.push("local start delimiter is not a registered original lexical source");
   if(r.kind==="binary")for(const p of r.indivisibleAtSplit??[])if(!lex.has(p)||!shapes.has(p))issues.push("split evidence is not a certified registered lexical fact");
   if(r.kind==="binary")for(const p of r.unlessFollowedBy??[])if(!lex.has(p)||!shapes.has(p))issues.push("continuation evidence is not a certified registered lexical fact");
   for(const fence of r.scopes??[])if(!lex.has(fence)||!shapes.has(fence))issues.push("scope evidence is not a certified registered lexical fact");
   if(!Number.isFinite(r.weight??0))issues.push("invalid grammar weight");
   if(dups.has(r.id))issues.push("duplicate production identifier");
   const license=supportLicenses.get(r);if(license&&!installedRules.has(license as RegisteredRule))issues.push("operand license must be a genuinely installed disjoint operation");
   if(!eq.has(r))issues.push("admission is not an engine-owned slot equation");
   if(!shapes.has(r.out))issues.push("unbounded output facet");
   if(!r.realize)issues.push("no deferred output realization");
   if(r.selectedInputs!=="left"&&r.selectedInputs!=="none"&&(r.kind==="unary"||r.selectedInputs!=="right"&&r.selectedInputs!=="both"))
     issues.push("missing or inadmissible selected payload roles for "+r.kind);
   if(r.kind==="observe")issues.push("observation evidence bucket not yet certified");
   const req=(p:P,rs?:readonly any[])=>{for(const x of rs??[])for(const f of [x.field,...(x.kind==="same"?[x.other]:[])])
     if(!slotNames.has(f)||f.port!==p)issues.push("opaque feature predicate");
     else if(x.kind==="oneOf"&&(!x.values.length||!x.values.every((v:unknown)=>valid(p,slotNames.get(f)!,v))))issues.push("membership outside declared finite slot");};
   if(r.kind!=="binary"){req(r.input,r.requires);if(!shapes.has(r.input))issues.push("unbounded input facet");}
   else{
     req(r.left,r.leftRequires);req(r.right,r.rightRequires);if(r.index)issues.push("opaque custom index is not a multiplicity proof");
     const L=new Set<string>(),R=new Set<string>();
     for(const pair of r.unify??[]){const l=slotNames.get(pair.left),q=slotNames.get(pair.right);
       if(!l||!q||pair.left.port!==r.left||pair.right.port!==r.right||shapes.get(r.left)?.layout[l]!==shapes.get(r.right)?.layout[q])issues.push("unproven axis equality");
       else{L.add(l);R.add(q);}}
     function bucket(p:P,bound:Set<string>,left:boolean,f:Filters){const shape=shapes.get(p);if(!shape)return null;
       const direct=lex.has(p)&&!producers.get(p)?.length;
       const oriented=density(p,f,!left);
       const w=width(p,f),extent=(left?atStart:atEnd).get(p)?1:left&&localStartCount.has(p)?localStartCount.get(p)!:!left&&localEndCount.has(p)?localEndCount.get(p)!:w;if(extent===null){
         // A distant genuine fence limits endpoint choices for any live
         // tuple, including a completely finite one. No origin coordinate
         // is needed in the live facet to license an endpoint proof.
         if(!input&&oriented!==0&&oriented!==1){
           const fx=footprint(p,f,!left),axes=Object.keys(shape.layout).filter(k=>!bound.has(k)&&!f.has(k));
           const joint=fx?rooted(p,f,!left,axes):null;
           if(fx&&joint!==null){let enriched=product([fx.fixed,joint]),ok=true;const variable:FencedExtentEvidence["variable"]=[];
            for(const [fence,rs] of fx.pivots){const e=rectangleSize(rs),j=rooted(p,f,!left,axes,fence);
             if(e===undefined){ok=false;break;}enriched=cap.add(enriched,product([e,j??joint]));
             variable.push({rectangles:rs,endpoints:e,roots:j??joint});}
            if(ok){fencedExtentEvidence.push({rule:r.id,side:left?"left":"right",port:p.id,fixedWidth:fx.fixed,ordinaryRoots:joint,variable,upper:enriched});return oriented===null?enriched:cap.min(enriched,oriented);}}
         }
         return oriented;
       }
       const factors:Capacity[]=[extent];for(const k of Object.keys(shape.layout))if(!bound.has(k)&&!f.has(k)){const d=shape.layout[k];
         if(d.kind==="token"&&w!==null){factors.push(w);continue;}
         if(d.kind!=="finite")return oriented;factors.push(choices(p,k,d.values));}
       const result=product(factors);return oriented===null?result:cap.min(result,oriented);}
     function conditionedBucket(p:P,bound:Set<string>,left:boolean,own:Filters){
       const f=settle(p,own);if(!f)return 0;
       let best=bucket(p,bound,left,f);if(best===0||best===1)return best;
       // The runtime indexes the exact original finite match, not all
       // possible kinds together. Each posting has one fixed key. Take a
       // maximum over its finite alternatives, never multiply key domains.
       for(const key of bound){const d=shapes.get(p)?.layout[key];if(d?.kind!=="finite"||f.has(key))continue;
         let worst:Capacity|null=0;for(const v of d.values){const filters=new Map(f);filters.set(key,v);const possible=settle(p,filters);if(!possible)continue;const b=bucket(p,bound,left,possible);if(b===null){worst=null;break;}worst=cap.max(worst,b);}
         if(worst!==null)best=best===null?worst:cap.min(best,worst);
       }
       // Every actual opposite mask is nonempty. The inverse posting never
       // emits states with its occupied role. On a genuinely fenced endpoint
       // bound the largest allowed facet population for any one such role;
       // do not enumerate masks or assume which role a patient will author.
       const license=indexedSupports.get(r),dims=shapes.get(p)?.layout;
       const fence=(left?atStart:atEnd).get(p)?1:(left?localStartCount:localEndCount).get(p);
       if(license&&fence!==undefined&&dims&&Object.keys(dims).every(k=>dims[k].kind==="finite")){
         let worst:Capacity=0;
         for(const omit of license){if(f.get(omit)===true)continue;let sets:Capacity=fence;
           for(const k of Object.keys(dims))if(k!==omit&&!bound.has(k)&&!f.has(k)){
             const axis=dims[k];if(axis.kind==="finite")sets=product([sets,choices(p,k,axis.values)]);}
           worst=cap.max(worst,sets);
         }best=best===null?worst:cap.min(best,worst);
       }return best;
     }
     const bl=conditionedBucket(r.left,L,true,imposed(r.left,r.leftRequires)),br=conditionedBucket(r.right,R,false,imposed(r.right,r.rightRequires));
     if(bl!==null||br!==null)row.pairFactor=cap.show(bl===null?br!:br===null?bl:cap.min(bl,br));
      row.leftBucket=bl===null?"unbounded":cap.show(bl);row.rightBucket=br===null?"unbounded":cap.show(br);
     if(bl===null&&br===null)issues.push("both actual endpoint/key buckets may multiply (unfixed live origin or remote span)");
     if(disjointUnions.has(r)){
      const x=unionEvidence.get(r.out.id+"+"),y=unionEvidence.get(r.out.id+"-");if(x&&y)row.disjointWork={symbolicSafeRows:cap.show(cap.max(x.fixedOnlyPerEndpoint,y.fixedOnlyPerEndpoint)),...workEnvelope.get(r.out),charge:"leftRows+rightRows"};}
     if(disjointUnions.has(r)&&width(r.out,empty)===null&&!unionEvidence.has(r.out.id+"+")&&!unionEvidence.has(r.out.id+"-"))
       issues.push("unbounded disjoint-support extent lacks a mutually exclusive variable pivot");
   }return row;
 });
 // Independent of a local posting certificate, a recursive producer may
 // reopen at every boundary and span every substring. Cut each dependency
 // cycle with a proved population bound, then propagate actual occurrence
 // incidence through the remaining finite grammar DAG. No whole-input
 // restriction is added to grant a certificate.
 function sources(p:P){return Object.keys(shapes.get(p)?.layout??{}).filter(k=>shapes.get(p)!.layout[k].kind!=="finite");}
 function endpointAxes(left:boolean) {
   const facts=new Map<P,Set<string>>();for(const p of ps)facts.set(p,new Set(sources(p).filter(k=>{
     if(!lex.has(p))return true;const shape=shapes.get(p)!;
     return shape.layout[k].kind==="token"||isVocabulary(shape.lexical)&&(left?shape.lexical.perStart:shape.lexical.perEnd)!==null;
   })));
   let changed=true;while(changed){changed=false;for(const p of ps)for(const k of facts.get(p)!){
     for(const r of producers.get(p)??[]){const e=assignmentInfo.get(r)?.[k];
       if(!e||!("from" in e)||r.kind==="binary"&&e.from!==(left?0:1)||!facts.get(r.kind==="binary"?(left?r.left:r.right):r.input)?.has(e.name)){
         facts.get(p)!.delete(k);changed=true;break;}
     }}}
   return facts;
 }
 const atLeft=endpointAxes(true),atRight=endpointAxes(false),pop=new Map<P,string>();
 const claimedWidth=new Map<P,string>();
 for(const p of ps){if(!shapes.has(p))continue;
   if(!producers.get(p)?.length&&lex.has(p)){pop.set(p,"direct registered lexical source count L");continue;}
   const w=width(p);if(w!==null){const n=cap.show(w);claimedWidth.set(p,n);pop.set(p,"finite source neighborhood W="+n);continue;}
   if(unionRanks.has(p)&&(density(p,empty,true)!==null||density(p,empty,false)!==null)){
     pop.set(p,"disjoint original slot union: <= "+unionRanks.get(p)+" nonempty seed daughters, finite oriented incidence");continue;}
   if((atStart.get(p)||atEnd.get(p)||localRegionPopulation.has(p))&&sources(p).every(k=>atLeft.get(p)!.has(k)||atRight.get(p)!.has(k)||rooted(p,empty,true,[k])!==null||rooted(p,empty,false,[k])!==null||catalogBound(p,k)!==null)){
     pop.set(p,localRegionPopulation.has(p)?"original registered boundary partition or exact enclosure: n + original lexical intervals, bounded live endpoint axes":"declared root/end relation + live source axes with oriented, provider-derived endpoint density");}
 }
 // A nonrecursive chain of functional joins transports a constant amount of
 // work per original lexical/previously certified occurrence, even when its
 // sources have variable width. This covers unit head + variable-span NP.
 let promoted=true;while(promoted){promoted=false;for(const p of ps){if(pop.has(p)||!shapes.has(p))continue;
   const rs=producers.get(p)??[];
   if(rs.length&&rs.every(r=>r.kind==="binary"?pop.has(r.left)&&pop.has(r.right):pop.has(r.input))){
     pop.set(p,"acyclic original-source incidence through certified local operations");promoted=true;}
 }}
 // Finite-height valences may be cyclic at the *port* but acyclic at
 // its actual requirements. Check dependencies at those original finite
 // slot conditions, not a hardcoded ordinal or user-asserted recursion cap.
 const closed=new Map<number,boolean>(),stack=new Set<number>();
 function stratified(p:P,f:Filters):boolean{
   if(pop.has(p))return true;const k=filterId(p,f);if(closed.has(k))return closed.get(k)!;if(stack.has(k))return false;
   const rs=producers.get(p)??[];if(!rs.length)return lex.has(p);stack.add(k);
   const ok=rs.every(r=>{const ds=dependencies(r,f);return !ds||ds.every(([q,c])=>stratified(q,c));});
   stack.delete(k);closed.set(k,ok);return ok;
 }
 // Filling one valence slot at a time visits every subset of the slots, so
 // walking the conditioned states doubles with each new slot. Rank them
 // instead. Read one slot along a dependency cycle: a step between two of its
 // values that never lead back to each other can be taken only finitely often
 // and cannot sustain the recursion. Drop it and look again. Ports left with
 // no cycle have finite height; only the others need the exact walk above.
 type Step={readonly r:RegisteredRule;readonly from:P;readonly side:number;readonly to:P};
 function finiteHeight():Set<P>{
   const nodes=[...ps].filter(p=>!pop.has(p)),steps:Step[]=[];
   for(const from of nodes)for(const r of producers.get(from)??[])
     dependencies(r,empty)?.forEach(([to],side)=>{if(!pop.has(to))steps.push({r,from,side,to});});
   const leaving=(edges:Iterable<Step>)=>{const m=new Map<P,Step[]>();for(const e of edges){const to=m.get(e.from);if(to)to.push(e);else m.set(e.from,[e]);}return m;};
   const recursive=(edges:readonly Step[])=>{const out=leaving(edges),of=components(nodes,p=>(out.get(p)??[]).map(e=>e.to));
     return edges.filter(e=>of.get(e.from)===of.get(e.to)).map(e=>({e,group:of.get(e.from)!}));};
   const slotValues=(p:P,k:string):readonly (Literal|undefined)[]=>{const d=shapes.get(p)?.layout[k];
     return d?.kind==="finite"?[...reach.get(p)?.get(k)??d.values]:[undefined];};
   /** The values of one slot that a step can lead between. */
   const moves=(e:Step,k:string)=>{const pairs:[string,string][]=[],name=(p:P,v:Literal|undefined)=>portNumbers.get(p)!+":"+(v===undefined?"":code(k,v));
     for(const v of slotValues(e.from,k)){const f=v===undefined?empty:settle(e.from,new Map([[k,v]])),ds=f&&dependencies(e.r,f);if(!ds)continue;
       const need=ds[e.side][1].get(k);for(const w of need===undefined?slotValues(e.to,k):[need])pairs.push([name(e.from,v),name(e.to,w)]);}
     return pairs;};
   let left=recursive(steps);
   for(let progress=true;progress&&left.length;){progress=false;
     const groups=new Map<number,Step[]>();for(const {e,group} of left){const to=groups.get(group);if(to)to.push(e);else groups.set(group,[e]);}
     const dropped=new Set<Step>();
     for(const edges of groups.values()){
       const slots=new Set<string>();for(const e of edges)for(const k of Object.keys(shapes.get(e.from)?.layout??{}))if(shapes.get(e.from)!.layout[k].kind==="finite")slots.add(k);
       for(const k of slots){const now=edges.filter(e=>!dropped.has(e)),read=now.map(e=>moves(e,k)),next=new Map<string,string[]>();
         for(const pairs of read)for(const [a,b] of pairs){const to=next.get(a);if(to)to.push(b);else next.set(a,[b]);}
         const of=components(next.keys(),n=>next.get(n)??[]);
         now.forEach((e,i)=>{if(read[i].every(([a,b])=>of.get(a)!==of.get(b))){dropped.add(e);progress=true;}});}
     }
     left=recursive(left.filter(x=>!dropped.has(x.e)).map(x=>x.e));
   }
   // Finite height also needs every branch to end in an original source.
   const open=new Set<P>(nodes.filter(p=>!producers.get(p)?.length&&!lex.has(p)));for(const {e} of left)open.add(e.from);
   for(let changed=true;changed;){changed=false;for(const e of steps)if(open.has(e.to)&&!open.has(e.from)){open.add(e.from);changed=true;}}
   return new Set(nodes.filter(p=>!open.has(p)));
 }
 const ranked=finiteHeight();
 for(const p of ps)if(!pop.has(p)&&shapes.has(p)&&(ranked.has(p)||stratified(p,empty)))pop.set(p,"finite-height source-incidence DAG from actual valence slot equations");
 const global=[...pop].map(([p,via])=>({port:p.id,via,...(claimedWidth.has(p)?{finiteSourceWidth:claimedWidth.get(p)}:{})})),unboundedExtents=[...ps].filter(p=>shapes.has(p)&&!pop.has(p)).map(p=>p.id);
 for(const entry of ports)if(unboundedExtents.indexOf(entry.id)!==-1)entry.issues.push("unbounded recursive extent/live origin neighborhood: no certified source incidence");
 return {fencedExtentEvidence,disjointExtentEvidence:[...unionEvidence.values()],boundExpressions:cap.expressions,supported:!ports.some(p=>p.issues.length)&&!rows.some(r=>r.issues.length)&&!cycle.size,ports,rows,nullableCycles:[...cycle],global,unboundedExtents};
}
/** A failed authoring check already computed the full certificate; diagnostics
 * can inspect the actual rejected proof without verifying the registry twice. */
export class UncertifiedGrammar extends TypeError {
 constructor(readonly certificate:Certificate,message:string){super(message);}
}
export function compileBoundedGrammar(g:Grammar,option?:{requireLexicalWork?:true}){
 const lexicalWork=option?.requireLexicalWork?requireLexicalWork(g):checkLexicalWork(g);
 const certificate=checkBoundedGrammar(g);if(!certificate.supported){const issues=[
   ...certificate.ports.filter(p=>p.issues.length).map(p=>p.id+": "+p.issues.join("; ")),
   ...certificate.rows.filter(r=>r.issues.length).map(r=>r.id+": "+r.issues.join("; ")),...certificate.nullableCycles.map(n=>"equal-width cycle: "+n)];
   throw new UncertifiedGrammar(certificate,"Uncertified composition registry\n"+issues.join("\n"));}
 const staticPivots=new Set<string>();for(const row of certificate.disjointExtentEvidence)for(const a of row.variableAtoms)staticPivots.add(a.source);
 return {...compileGrammar(g),certificate,lexicalWork,
   /** Optional prospective proof over the same installed registry, with no
    * fabricated source or chart metrics. Not a parser or admission decision. */
   sourceCertificate(tokens:number,facts:readonly Lexeme<any>[],original?:readonly unknown[],context?:object,issuers?:ReadonlyMap<object,object>){
     return boundedCertificate(g,originalIncidence(g,tokens,facts,original,context,issuers),staticPivots);}};
}
