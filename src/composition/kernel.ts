import {originalEndDeductions} from "./kernel/region-demand";
import {pairedRelations,pairedStrata,boxedUnions,boxedDomain,type PhysicalBoxes,type BoxReceipt} from "./kernel/paired-rule";
import {demandedSeams,type InputArc} from "./kernel/series-seam";
import {indexedSupports,DisjointPosting} from "./kernel/disjoint-support";
import {readResult,type ResultNode,type SelectedInputs} from "./kernel/selected-result";
import {compareSelectedSources,proofOrder, Rank, RankInput, RankWork} from "./kernel/proof-order";
import { compileRegions,genuineRegion,type Region,type RegionTest } from "./region";
export {sourceRegion} from "./region";
import { verifyMappedReading } from "./lexical-reading";
import { checkUncoveredSchema,isVocabulary, verifyVocabulary,opaqueCoverageSource,independentOpaqueSource } from "./vocabulary";
import { shapes,sourceAtoms } from "./shape";
/** The generic composition kernel knows only ports, registered deductions, token
 * intervals and native witness identity. It cannot establish a clinical owner.
 * A port's semantic key names exactly the information its successors observe.
 * Include original owner/occurrence objects in a compound key when identity
 * matters; identical text, coding or source offsets are not an owner key. */
// A registered output may preserve the original interval without interpreting
// it. Its span is missing coverage once, irrespective of child proof count.
const retainedOnly=new WeakSet<object>();
export function uninterpretedInterval<P extends object>(port:P):P{retainedOnly.add(port);return port;}
const unresolvedOpeners=new WeakMap<object,true|WeakSet<object>>();
/** Declare the lexical head of a genuine still-open constituent. A source
 * interval containing such a head cannot be offered as a wholly uncoded,
 * independent sentence; only its real grammatical discharge can close it. */
export function requiresComplement<P extends object>(p:P,originalRows?:readonly object[]):P{unresolvedOpeners.set(p,originalRows?new WeakSet(originalRows):true);return p;}
export type KeyPart = string | number | bigint | symbol | boolean | null | undefined | object;
export type SemanticKey = string | readonly KeyPart[];
export type JoinKey = string | number | object;
declare const resultType: unique symbol;
export interface Port<T,Result=T> {
  readonly [resultType]?: Result;
  readonly id: string;
  readonly key: (value: T) => SemanticKey;
  /** Stable grammar preference for otherwise equal-score readings. Objects are
   * identities for packing, never an implicit declaration of preference.
   * A provider with opaque distinguishable readings but no stable surface key
   * must declare this discriminator if its selected identity matters. Truly
   * indistinguishable ties have no order independent of source allocation. */
  readonly preference?: (value:T)=>string|undefined;
}
export function port<T>(id: string, key: (value: T) => SemanticKey, preference?:(value:T)=>string|undefined): Port<T> { return { id, key, preference }; }

/** Opaque object carriers never pack on a shortened key alone. A grammar may
 * instead declare a record's *complete* immutable carrier as named slots.
 * Every emitted field must be declared; original object-valued slots compare
 * by identity, never by JSON or a range label. The shell carries no owner. */
const recordSlots = new WeakMap<object, readonly string[]>();
export function recordPort<T extends object>(name: string, layout: { readonly [K in keyof Required<T>]: true }): Port<T> {
  const slots = Object.keys(layout);
  const p = port<T>(name, value => slots.map(k => (value as Record<string,KeyPart>)[k]));
  recordSlots.set(p, slots);
  return p;
}

/** Only the declared facet flows into grammar operations. The result is
 * reconstructed from one selected packed proof and cannot license a join. */
const deferred = new WeakSet<object>();
export function factoredPort<I,R>(name:string, layout:((v:I)=>SemanticKey)|{readonly [K in keyof Required<I>]:true}):Port<I,R> {
  const p=typeof layout==="function"?port<I>(name,layout as (v:I)=>SemanticKey):recordPort(name,layout as never);
  deferred.add(p);return p as unknown as Port<I,R>;
}

export interface Field<T,V extends KeyPart=KeyPart> {
  readonly port: Port<T,any>; readonly id: string; readonly read: (v:T)=>V;
}
export function field<T,V extends KeyPart>(port:Port<T,any>, id:string, read:(v:T)=>V):Field<T,V> {
  return {port,id,read};
}
type Requirement<T> = { readonly kind:"present"; readonly field:Field<T> } |
  { readonly kind:"is"; readonly field:Field<T>; readonly value: KeyPart } |
  { readonly kind:"same"; readonly field:Field<T>; readonly other:Field<T> } |
  { readonly kind:"oneOf"; readonly field:Field<T>; readonly values:readonly KeyPart[] };
export function present<T>(f:Field<T>):Requirement<T> {return {kind:"present",field:f};}
export function is<T,V extends KeyPart>(f:Field<T,V>, value:V):Requirement<T> {return {kind:"is",field:f,value};}
export function isOneOf<T,V extends KeyPart>(f:Field<T,V>,...values:V[]):Requirement<T>{return Object.freeze({kind:"oneOf",field:f,values:Object.freeze(values.slice())});}
export function same<T,V extends KeyPart>(f:Field<T,V>, g:Field<T,V>):Requirement<T> {return {kind:"same",field:f,other:g};}
export function agree<L,R,V extends KeyPart>(left:Field<L,V>, right:Field<R,V>) {return {left,right};}
/** Rules observe their original daughters' typed values and intervals, not
 * alternative parse scores or a particular exotic derivation of an equal value. */
export interface Operand<T> {
  readonly port: Port<T,any>; readonly start: number; readonly end: number; readonly value: T;
}
export interface Selected<R> {
  readonly port: Port<any,R>; readonly start:number; readonly end:number; readonly value:R;
}
export interface Constituent<R> extends Selected<R> {
  readonly score: number; readonly declaredCoverage?:number; readonly unanalysed?: number; readonly proof: Proof;
  /** Each incoming deduction links to shared child cells. May encode an
   * exponential number of distinct histories without enumerating them. */
  readonly supports:readonly Support<R>[];
}
export interface Support<R> {readonly score:number; readonly proof:Proof; readonly value:R}

export type Proof = {readonly kind:"paired-series";readonly rule:string;readonly demand:Constituent<unknown>;readonly closing:Constituent<unknown>;readonly selected:()=>readonly Constituent<unknown>[]} | { readonly kind: "lexical"; readonly source: object; readonly producer?: object; readonly vocabularyMatch?:object } |
  { readonly kind: "unary"; readonly rule: string; readonly input: Constituent<unknown> } |
  { readonly kind: "binary"; readonly rule: string; readonly left: Constituent<unknown>; readonly right: Constituent<unknown> };
export interface Lexeme<T> extends Operand<T> {
  readonly source: object; readonly producer?: object; readonly score: number; readonly preference?:string; readonly vocabularyMatch?:object; readonly mappedReading?:object; readonly selectedResult?: {readonly value:unknown};
}
export function lexeme<T>(p: Port<T>, start: number, end: number, value: T, source: object, score = 0, producer?: object): Lexeme<T> {
  return { port: p, start, end, value, source, score, producer };
}

interface Boundaries { readonly atStart?: true; readonly atEnd?: true;
  /** A clause-local prefix starts at the most recent original boundary's
   * end, or zero before the first. Applies only to this declared production;
   * a nested constituent isn't silently licensed as a new local start. */
  readonly fromBoundary?: Port<any,any>;
  readonly fromRegion?:RegionTest;
  /** Source enclosures which this production may contain or be contained by,
   * but never straddle. The evidence must come from a registered lexical port. */
  readonly scopes?:readonly Port<any,any>[];
}
interface BaseRule<O,OR=O> extends Boundaries { readonly selectedInputs?:SelectedInputs; readonly id: string; readonly out: Port<O,OR>; readonly weight?: number }
export interface Unary<I,O,IR=I,OR=O> extends BaseRule<O,OR> {
  readonly input: Port<I,IR>; readonly requires?: readonly Requirement<I>[]; readonly apply: (i: Operand<I>) => O | undefined;
  readonly realize?: (facet:O,input:Selected<IR>)=>OR;
}
type BooleanSlot<T> = Extract<{[K in keyof T]-?:T[K] extends boolean?K:never}[keyof T],string>;
export interface Binary<L,R,O,LR=L,RR=R,OR=O> extends BaseRule<O,OR> {
  readonly left: Port<L,LR>; readonly right: Port<R,RR>;
  /** Unmarked attachment cannot jump into or out of an explicitly
   * enclosed operand. Other operators can still join at the same split. */
  readonly withoutEnclosureSeam?:PhysicalBoxes;
  /** A split may not fall strictly inside one of these authenticated
   * original lexical operands. The boundaries of the operand are free. */
  readonly indivisibleAtSplit?:readonly Port<any,any>[];
  /** A bare right argument cannot close at the onset of one of its registered lexical continuations. */
  readonly unlessFollowedBy?:readonly Port<any,any>[];
  readonly leftRequires?: readonly Requirement<L>[]; readonly rightRequires?: readonly Requirement<R>[];
  /** Prefer this selected original argument only after this actual typed
   * relation accepts. It never promotes a colliding lexical reading globally. */
  readonly declaredArgument?: {readonly side:"left";readonly slot:BooleanSlot<L>} | {readonly side:"right";readonly slot:BooleanSlot<R>};

  readonly unify?: readonly { readonly left:Field<L>; readonly right:Field<R> }[];
  readonly index?: { readonly left: (left: Operand<L>) => JoinKey | undefined;
    readonly right: (right: Operand<R>) => JoinKey | undefined };
  readonly apply: (left: Operand<L>, right: Operand<R>) => O | undefined;
  readonly realize?: (facet:O,left:Selected<LR>,right:Selected<RR>)=>OR;
}
/** An original lexical certificate may bound a same-width deduction. Its
 * span covers the selected daughter, rather than consuming its words twice. */
export interface Observation<I,E,O,IR=I,OR=O> extends BaseRule<O,OR> {
  readonly input:Port<I,IR>;readonly evidence:Port<E>;readonly at:"start"|"end"|"exact";
  readonly requires?:readonly Requirement<I>[];
  readonly apply:(daughter:Operand<I>,evidence:Operand<E>)=>O|undefined;
  readonly realize?:(facet:O,daughter:Selected<IR>,evidence:Selected<E>)=>OR;
}
export function observe<I,E,O,IR=I,OR=O>(d:Observation<I,E,O,IR,OR>){return {kind:"observe" as const,...d};}
export function unary<I,O,IR=I,OR=O>(definition: Unary<I,O,IR,OR>) { return { kind: "unary" as const, ...definition }; }
export function binary<L,R,O,LR=L,RR=R,OR=O>(definition: Binary<L,R,O,LR,RR,OR>) { return { kind: "binary" as const, ...definition }; }

// Heterogeneous ports erase the carrier only inside the compiler after the
// typed rule factories have connected the operands and result.
type Any = any;
type Rule = ReturnType<typeof observe<Any,Any,Any>> | ReturnType<typeof unary<Any,Any>> | ReturnType<typeof binary<Any,Any,Any>>;
type BRule = Extract<Rule, { kind: "binary" }>;
type URule = Exclude<Rule, { kind: "binary" }>;
type P = Port<Any>;
export type RegisteredRule = Rule;
export interface Grammar { readonly lexicalPorts: readonly Port<Any>[]; readonly phraseRules: readonly Rule[] }
export interface Metrics extends RankWork {
  seriesArcs:number;seriesVisited:number;seriesStored:number;seriesQueries:number;spans: number; states: number; predictions:number; lexicalOffers: number; unaryAttempts: number; binaryAttempts: number;
  realizationCalls:number; accepted: number; packed: number; indexedLookups: number; indexedPostings: number; supportSetComparisons:number; supportIndexWordReads:number; maxCellWidth: number;
}

/** Reused by the prospective work witness. It verifies original provider,
 * physical interval and original-row licensing without constructing a chart. */
export function lexicalInputVerifier(lexical:ReadonlySet<Port<any>>,tokenCount:number,sourceTokens?:readonly unknown[],sourceContext?:object,sourceContextsByIssuer?:ReadonlyMap<object,object>){
 const seenVocabulary=new Map<Port<any>,WeakSet<object>>();
 return (e:Lexeme<any>)=>{
      if(!Number.isInteger(e.start)||!Number.isInteger(e.end)||e.start<0||e.end>tokenCount||e.start>=e.end)
        throw RangeError("Invalid lexical composition interval");
      if(!Number.isFinite(e.score))throw TypeError("Invalid lexical composition score");
      if(!lexical.has(e.port))throw TypeError("Unregistered lexical port identity: "+e.port.id);
      const shape=shapes.get(e.port);if(shape){
        if(!shape.lexical||!e.selectedResult)throw TypeError("Missing licensed lexical facet/result: "+e.port.id);
        if(isVocabulary(shape.lexical)){const match=e.vocabularyMatch??e.source;
          const scope=sourceContextsByIssuer ? e.producer && sourceContextsByIssuer.get(e.producer) : sourceContext;
          verifyVocabulary(shape.lexical,match,sourceTokens,e.start,e.end,scope);checkUncoveredSchema(match,lexical);verifyMappedReading(e,scope);
          let used=seenVocabulary.get(e.port);if(!used)seenVocabulary.set(e.port,used=new WeakSet());
          if(used.has(match))throw TypeError("Duplicate installed vocabulary occurrence at "+e.port.id);
          used.add(match);}
        if(shape.lexical==="unit"&&e.end!==e.start+1)throw TypeError("Lexical unit must cover its one original token: "+e.port.id);
      }
 return shape;
 };
}
interface State { fact: Constituent<Any>; selected:Selected<Any>; result:ResultNode<Any>; input: Operand<Any>; meaning: string; tie: Rank; reads?:Map<Field<Any>,KeyPart> }
type Cell = Map<P,Map<string,State>>;
function append<K,V>(map: Map<K,V[]>, key: K, value: V) {
  const bucket=map.get(key); if(bucket)bucket.push(value); else map.set(key,[value]);
}
function part(value: string) { return value.length + ":" + value; }
function id(value: string) { return part(value); }
class Order {
  private items: number[] = [];
  get size() { return this.items.length; }
  peek(){return this.items[0];}
  push(value:number) {
    const a=this.items;let i=a.length;a.push(value);
    while(i){const parent=(i-1)>>1;if(a[parent]<=value)break;a[i]=a[parent];i=parent;}a[i]=value;
  }
  pop() {
    const a=this.items,first=a[0],tail=a.pop()!;
    if(a.length){let i=0;while(i*2+1<a.length){let child=i*2+1;if(child+1<a.length&&a[child+1]<a[child])child++;
      if(a[child]>=tail)break;a[i]=a[child];i=child;}a[i]=tail;}
    return first;
  }
}

export function compileGrammar(grammar: Grammar, mode:"authoring"|"runtime"="authoring") {
  const verify=mode==="authoring";
  const ports = new Map<string,P>(), rules = new Set<string>();
  const unaryBy = new Map<P,URule[]>(), byLeft = new Map<P,BRule[]>(), byRight = new Map<P,BRule[]>();
  const incoming = new Map<P,number>(), rank = new Map<P,number>(), order: P[] = [];
  function register(p:P) {
    const old=ports.get(p.id);if(verify&&(old&&old!==p))throw TypeError("Conflicting composition port: "+p.id);
    if(!old){ports.set(p.id,p);incoming.set(p,0);}
  }
  const fields = new Map<P,Map<string,Field<Any>>>();
  function bind(p:P, f:Field<Any>) {
    if(f.port!==p)throw TypeError("Composition feature is on the wrong port: "+f.id);
    let set=fields.get(p);if(!set)fields.set(p,set=new Map());
    const old=set.get(f.id);if(old&&old!==f)throw TypeError("Conflicting composition feature: "+p.id+"/"+f.id);
    set.set(f.id,f);
  }
  function requirements(p:P, req?:readonly Requirement<Any>[]) {
    for(const r of req??[]){bind(p,r.field);if(r.kind==="same")bind(p,r.other);}
  }
  const first=new Map<P,P[]>();
  const lexical = new Set<P>(grammar.lexicalPorts), observed=new Set<P>(), enclosures=new Set<P>(), partitions=new Set<P>(),regions=new Set<Region>(),suffixes=new Set<Region>(),suffixBoundary=new Set<P>();
  for(const p of lexical){if(verify&&(deferred.has(p)&&!shapes.get(p)?.lexical))throw TypeError("Deferred port cannot be a lexical source: "+p.id);register(p);}
  const installed=[...grammar.phraseRules].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  for(const rule of installed) {
    if(verify&&(rules.has(rule.id)))throw TypeError("Duplicate composition rule: "+rule.id);
    if(verify&&(!Number.isFinite(rule.weight??0)))throw TypeError("Invalid composition rule weight: "+rule.id);
    if(verify&&(deferred.has(rule.out)!==!!rule.realize))throw TypeError("Deferred output requires its own realization: "+rule.id);
    if(verify)rules.add(rule.id);register(rule.out);append(first,rule.out,rule.kind==="binary"?rule.left:rule.input);
    if(rule.fromRegion){const q=rule.fromRegion,r=q.region;if(verify&&(!genuineRegion(q)||!lexical.has(r.boundary)||[...r.enclosures,...r.starts,...r.startsAfter].some(p=>!lexical.has(p))))throw TypeError("Unlicensed source region");
      if(q.mode==="suffix"){suffixes.add(r);suffixBoundary.add(r.boundary);}
      partitions.add(r.boundary);for(const p of [...r.enclosures,...r.starts,...r.startsAfter])enclosures.add(p);regions.add(r);}
    if(rule.fromBoundary){if(verify&&(!lexical.has(rule.fromBoundary)))throw TypeError("Local start is not registered lexical evidence");partitions.add(rule.fromBoundary);}
    if(rule.kind==="binary")for(const p of rule.indivisibleAtSplit??[]){if(verify&&!lexical.has(p))throw TypeError("Split evidence is not registered lexical evidence: "+p.id);enclosures.add(p);}
    if(rule.kind==="binary")for(const p of rule.unlessFollowedBy??[]){if(verify&&!lexical.has(p))throw TypeError("Continuation is not registered lexical evidence: "+p.id);observed.add(p);}
    for(const p of rule.scopes??[]){if(verify&&(!lexical.has(p)))throw TypeError("Scope is not registered lexical evidence: "+p.id);enclosures.add(p);}
    if(rule.kind!=="binary"){
      if(rule.kind==="observe"){if(verify&&(!lexical.has(rule.evidence)))throw TypeError("Observation is not registered lexical evidence: "+rule.evidence.id);observed.add(rule.evidence);}
      register(rule.input);if(verify)requirements(rule.input,rule.requires);append(unaryBy,rule.input,rule);
      incoming.set(rule.out,incoming.get(rule.out)!+1);}
    else {register(rule.left);register(rule.right);if(verify){requirements(rule.left,rule.leftRequires);requirements(rule.right,rule.rightRequires);
      for(const pair of rule.unify??[]){bind(rule.left,pair.left);bind(rule.right,pair.right);}}
      append(byLeft,rule.left,rule);append(byRight,rule.right,rule);}
  }
  // Equal-width (unary) closure is a finite declared DAG. Every binary
  // deduction strictly widens a positive interval; neither path can loop.
  const ready: P[]=[];for(const [p,n] of incoming) if(!n)ready.push(p);
  for(let i=0;i<ready.length;i++){const p=ready[i];rank.set(p,order.length);order.push(p);
    for(const r of unaryBy.get(p)??[]){const n=incoming.get(r.out)!-1;incoming.set(r.out,n);if(!n)ready.push(r.out);}}
  if(verify&&(order.length!==ports.size))throw TypeError("Cyclic equal-width composition rules");
  const boxedPorts=new Map<P,PhysicalBoxes>(),boxProviders=new Set<P>();for(const r of installed){const b=boxedUnions.get(r);if(!b)continue;boxedPorts.set(r.out,b);boxProviders.add(b.opening);boxProviders.add(b.closing);}
  const pairBoxes=new Set<PhysicalBoxes>(boxedPorts.values());for(const r of installed){const b=pairedRelations.get(r)?.boxes??(r.kind==="binary"?r.withoutEnclosureSeam:undefined);if(!b)continue;pairBoxes.add(b);boxProviders.add(b.opening);boxProviders.add(b.closing);}
  const endHints=new Set<P>();for(const r of suffixes)for(const p of r.ends)endHints.add(p);
  const influence=originalEndDeductions(installed,endHints,lexical);
  const all=new Set(installed);
  function stageMap(s:{rules:Set<RegisteredRule>;demands:Set<P>;build:RegisteredRule[]},omit?:Set<RegisteredRule>){
    const transform=<K,V extends RegisteredRule>(map:Map<K,V[]>)=>new Map([...map].map(([p,rs])=>[p,rs.filter(r=>s.rules.has(r)&&!omit?.has(r))] as const).filter(e=>e[1].length));
    return {...s,unary:transform(unaryBy),byLeft:transform(byLeft),byRight:transform(byRight)};
  }
  const base={rules:all,demands:new Set<P>(),build:[] as RegisteredRule[]};
  const naked=[{...base,unary:unaryBy,byLeft,byRight}];
  const pairEntrances=new Set(installed.filter(r=>r.kind!=="binary"&&pairedRelations.has(r)).map(r=>(r as Unary<any,any>).input));
  const levels=pairedStrata(installed),staged=levels.map(s=>stageMap(s));
  const primed=stageMap({rules:influence.part,demands:influence.ports,build:[]});
  const hinted=[primed,stageMap(base,influence.part)],hintedPairs=[primed,...levels.map(s=>stageMap(s,influence.part))];
  return { parse(tokenCount:number, entries:readonly Lexeme<Any>[], roots?:readonly P[],sourceTokens?:readonly unknown[],sourceContext?:object,sourceContextsByIssuer?:ReadonlyMap<object,object>) {
    const metrics: Metrics = {seriesArcs:0,seriesVisited:0,seriesStored:0,seriesQueries:0,spans:0,states:0,predictions:0,lexicalOffers:0,unaryAttempts:0,binaryAttempts:0,accepted:0,
      realizationCalls:0,packed:0,indexedLookups:0,indexedPostings:0,supportSetComparisons:0,supportIndexWordReads:0,maxCellWidth:0,rankNodes:0,rankComparisons:0,rankTreeSteps:0};
    // The unscoped query exposes all legal cells; requesting root ports
    // demands only their reachable deductions. Both use this identical
    // chart, ranking and proof construction. Prediction is an overestimate:
    // unknown operand features never suppress a possible registered rule.
    const needed:(Set<P>|undefined)[]|undefined=roots?[]:undefined;
    function expect(start:number,p:P) {
      if(!needed)return;
      const set=needed[start]??=new Set();if(set.has(p))return;
      const todo=[p];set.add(p);metrics.predictions++;
      while(todo.length){for(const daughter of first.get(todo.pop()!)??[]){
        if(set.has(daughter))continue;set.add(daughter);metrics.predictions++;todo.push(daughter);
      }}
    }
    for(const p of roots??[]){if(verify&&(ports.get(p.id)!==p))throw TypeError("Unknown requested composition result: "+p.id);expect(0,p);}
    const charts: (Map<number,Cell>|undefined)[] = [], spans: (Order|undefined)[] = [];
    const posts: (Map<BRule,Map<JoinKey,State[]>|DisjointPosting<State>>|undefined)[] = [];
    const ids=new WeakMap<object,number>(),symbols=new Map<symbol,number>();let nextIdentity=0;
    // Allocation order is only identity interning; stable semantic keys and
    // registered rule IDs rank competitors. Native owner objects must not
    // be equated merely because JSON or toString prints them alike.
    const records=new Map<P,Map<string,object>>();
    function key(k: SemanticKey) {
      if(typeof k==="string")return "s"+part(k);
      let result="k";for(const v of k){
        if(v===null||v===undefined){result+=v===null?"n":"u";continue;}
        if(typeof v==="object"||typeof v==="function"){let x=ids.get(v);if(x===undefined)ids.set(v,x=++nextIdentity);result+="o"+x+";";}
        else if(typeof v==="symbol"){let x=symbols.get(v);if(x===undefined)symbols.set(v,x=++nextIdentity);result+="y"+x+";";}
        else if(typeof v==="bigint")result+="b"+v+";";
        else result+=typeof v==="string"?"s"+part(v):typeof v==="boolean"?(v?"t":"f"):"d"+(Object.is(v,-0)?"-0":v)+";";
      }return result;
    }
    function stable(k:SemanticKey):string {
      if(typeof k==="string")return "s"+part(k);
      let result="k";for(const v of k){
        if(typeof v==="object"&&v!==null||typeof v==="function")result+="o";
        else if(typeof v==="symbol")result+="y"+part(Symbol.keyFor(v)??String(v).slice(7,-1));
        else result+=key([v]);
      }return result;
    }
    const hints=new Map<P,Uint8Array>();
    const {compare,intern}=proofOrder(metrics);
    const projectOrigin=sourceAtoms();
    function child(s:State,side:"left"|"right",select:SelectedInputs|undefined):Selected<Any> {
      if(select===undefined||select==="both"||select===side)return s.selected;
      const {start,end,port}=s.selected;return {start,end,port,get value():never{throw TypeError("Undeclared selected-result daughter: "+side);}};
    }
    function offer<T>(p:Port<T>, start:number,end:number,value:T,score:number,proof:Proof,order:RankInput,realize?:(v:T)=>Any,left?:State,right?:State,select?:SelectedInputs,originalCoverage?:number){
      if(endHints.has(p)){let positions=hints.get(p);if(!positions)hints.set(p,positions=new Uint8Array(tokenCount+1));positions[start]=1;}
      const endCells=charts[end]??=new Map();let cell=endCells.get(start);
      if(!cell){endCells.set(start,cell=new Map());(spans[end]??=new Order()).push(-start);metrics.spans++;}
      let states=cell.get(p);if(!states)cell.set(p,states=new Map());
      const shape=shapes.get(p);
      if(shape)value=projectOrigin(shape.layout,value as Record<string,unknown>,proof.kind==="lexical"?{source:proof.source,producer:proof.producer,reading:proof.vocabularyMatch,start,end}:undefined) as T;
      const proposal=p.key(value),semantic=key(proposal), slots=recordSlots.get(p);
      if(slots){
        const obj=value as object;
        if(verify&&Object.getPrototypeOf(obj)!==Object.prototype)throw TypeError("Non-record value at "+p.id);
        if(verify)for(const own of Reflect.ownKeys(obj))if(typeof own!=="string"||slots.indexOf(own)<0||
            !("value" in Object.getOwnPropertyDescriptor(obj,own)!))throw TypeError("Undeclared record slot at "+p.id+": "+String(own));
        let intern=records.get(p);if(!intern)records.set(p,intern=new Map());
        const previous=intern.get(semantic);
        if(previous)value=previous as T;
        else {const shell:Record<string,unknown>={};for(const k of slots)Object.defineProperty(shell,k,{value:(obj as Record<string,unknown>)[k],enumerable:true});
          value=Object.freeze(shell) as T;intern.set(semantic,value as object);}
      }
      // A key merely locates proposals. All opaque value distinctions that a
      // downstream apply may inspect must survive even when its key is lossy.
      const exact=key([value as KeyPart]), meaning=id(semantic)+exact+
        (proof.kind==="lexical"&&!shape?key([proof.source,proof.producer]):""),old=states.get(meaning);
      const tie=intern({preference:order.preference??p.preference?.(value),local:part(stable(proposal))+
        part(stable([value as KeyPart]))+order.local,left:order.left,right:order.right});
      const facet=value;
      const result:ResultNode<Any>=realize?{done:false,value:undefined,run:()=>{metrics.realizationCalls++;return realize(facet);},
        left:select==="right"||select==="none"?undefined:left?.result,right:select==="left"||select==="none"?undefined:right?.result}:{done:true,value:facet};
      // Observations add evidence over an existing interval; never charge its coverage twice.
      const missing=retainedOnly.has(p)?end-start:proof.kind==="lexical"?(opaqueCoverageSource(shape?.lexical)?end-start:0):(left?.fact.unanalysed??0)+(right&&right.fact.start===left?.fact.end?(right.fact.unanalysed??0):0);
      // Only selected source occurrences count: a declared original contributes
      // its own extent. Source observations do not double-count overlapping words.
      const declaredCoverage=retainedOnly.has(p)?0:originalCoverage??(left?.fact.declaredCoverage??0)+(right&&right.fact.start===left?.fact.end?(right.fact.declaredCoverage??0):0);
      const arm:Support<Any>={score,proof,get value(){return readResult(result);}};
      const supports=old?.fact.supports as Support<Any>[]|undefined??[];
      supports.push(arm);
      if(old){metrics.packed++;const rank=(old.fact.unanalysed??0)-missing||compareSelectedSources(old.fact.declaredCoverage??0,declaredCoverage,old.fact.score,score);
        if(rank<0||rank===0&&compare(old.tie,tie)<=0)return old;}
      else metrics.states++;
      const input={port:p,start,end,value};
      const selected={port:p,start,end,get value(){return arm.value;}};
      const state={input,selected,result,fact:{port:p,start,end,get value(){return arm.value;},score,declaredCoverage,unanalysed:missing,proof,supports},meaning,tie};
      states.set(meaning,state);
      if(states.size>metrics.maxCellWidth)metrics.maxCellWidth=states.size;return state;
    }
    const evidence=new Map<P,{starts:Map<number,State[]>;ends:Map<number,State[]>}>();
    const covered=new Map<P,{i:number;j:number}[]>(),fences=new Map<P,{open:Int32Array;close:Int32Array}>();
    const hardEvidence=new Map<P,{i:number;j:number}[]>();
    const localStarts=new Map<P,Int32Array>();for(const p of partitions)localStarts.set(p,new Int32Array(tokenCount+1));
    // O(N+L) occupancy from authentic lexical postings. No spelling list,
    // clinical payload read, second chart, or partial clause recognition.
    let blocked:Int32Array|undefined;
    if(entries.some(e=>opaqueCoverageSource(shapes.get(e.port)?.lexical))){
      blocked=new Int32Array(tokenCount+1);
      for(const e of entries){const required=unresolvedOpeners.get(e.port);
        if(required===true||required&&e.vocabularyMatch&&required.has((e.vocabularyMatch as {row:object}).row)){blocked[e.start]++;blocked[e.end]--;}}
      let open=0,total=0;for(let i=0;i<tokenCount;i++){open+=blocked[i];blocked[i]=total;if(open)total++;}blocked[tokenCount]=total;
    }
    const seeded=endHints.size?new Set<P>():undefined,boxesObserved=new Map<P,BoxReceipt[]>();let hasPhysicalNomination=false;
    const verifyInput=verify?lexicalInputVerifier(lexical,tokenCount,sourceTokens,sourceContext,sourceContextsByIssuer):undefined;
    for(const e of entries) {
      const shape=verifyInput?verifyInput(e):shapes.get(e.port);
      if(blocked&&independentOpaqueSource(shape?.lexical)&&blocked[e.end]!==blocked[e.start])continue;
      seeded?.add(e.port);if(pairEntrances.has(e.port))hasPhysicalNomination=true;
      if(boxProviders.has(e.port)&&e.vocabularyMatch){const row=(e.vocabularyMatch as {row:object}).row;if(row&&typeof row==="object")append(boxesObserved,e.port,{start:e.start,end:e.end,row});}
      metrics.lexicalOffers++;const state=offer(e.port,e.start,e.end,e.value,e.score,{kind:"lexical",source:e.source,...(e.vocabularyMatch?{vocabularyMatch:e.vocabularyMatch}:isVocabulary(shape?.lexical)?{vocabularyMatch:e.source}:{}),...(e.producer?{producer:e.producer}:{})},{local:"0"+id(e.port.id),preference:e.preference},e.selectedResult?()=>e.selectedResult!.value:undefined);
      if(observed.has(e.port)){let row=evidence.get(e.port);if(!row)evidence.set(e.port,row={starts:new Map(),ends:new Map()});
        append(row.starts,e.start,state);append(row.ends,e.end,state);}
      if(suffixBoundary.has(e.port))append(hardEvidence,e.port,{i:e.start,j:e.end});
      if(enclosures.has(e.port))append(covered,e.port,{i:e.start,j:e.end});
      const partition=localStarts.get(e.port);if(partition)partition[e.end]=e.end;
    }
    for(const ends of localStarts.values())for(let i=1;i<ends.length;i++)if(!ends[i])ends[i]=ends[i-1];
    let inRegion=compileRegions(regions,localStarts,covered,tokenCount,hardEvidence,suffixes,hints);
    // Sweep once per actually present delimiter type. At a typed boundary,
    // only the innermost active opening/closing limit can be crossed first.
    for(const [p,intervals] of covered){
      intervals.sort((a,b)=>a.i-b.i || b.j-a.j);const openings=new Order(),closings=new Order();
      const open=new Int32Array(tokenCount+1),close=new Int32Array(tokenCount+1);
      let k=0;for(let i=0;i<=tokenCount;i++){
        while(openings.size&&intervals[-openings.peek()].j<=i)openings.pop();
        while(closings.size&&closings.peek()<=i)closings.pop();
        open[i]=openings.size?intervals[-openings.peek()].i:-1;close[i]=closings.size?closings.peek():tokenCount;
        while(k<intervals.length&&intervals[k].i===i){openings.push(-k);closings.push(intervals[k++].j);}
      }
      fences.set(p,{open,close});
    }
    function crosses(scopes:readonly P[]|undefined,start:number,end:number){
      for(const p of scopes??[]){const f=fences.get(p);if(f&&(end>f.close[start]||start<f.open[end]))return true;}return false;
    }
    function interior(operands:readonly P[]|undefined,split:number){for(const p of operands??[]){const f=fences.get(p);if(f&&f.open[split]>=0)return true;}return false;}
    const any={};
    function hasContinuation(ports:readonly P[],end:number){for(const p of ports)if(evidence.get(p)?.starts.has(end))return true;return false;}
    function read(state:State,f:Field<Any>):KeyPart {
      const cache=state.reads??=new Map();if(cache.has(f))return cache.get(f);
      const value=f.read(state.input.value);cache.set(f,value);return value;
    }
    function selectedArgumentCoverage(arg:{side:"left"|"right";slot:string},left:State,right:State){
      const child=arg.side==="left"?left:right,other=arg.side==="left"?right:left;
      // Count the selected original interval once; never credit it in addition
      // to any declarations already nested within the same selected argument.
      return (other.fact.declaredCoverage??0)+(child.input.value[arg.slot]===true
        ?child.fact.end-child.fact.start:child.fact.declaredCoverage??0);
    }
    function satisfies(state:State, list?:readonly Requirement<Any>[]) {
      for(const req of list??[]){const v=read(state,req.field);
        if(req.kind==="present"?v===undefined||v===null:req.kind==="is"?!Object.is(v,req.value):req.kind==="oneOf"?req.values.indexOf(v)<0:
            v===undefined||v===null||!Object.is(v,read(state,req.other)))return false;
      }return true;
    }
    function match(r:BRule,a:State,left:boolean): JoinKey | undefined {
      if(!satisfies(a,left?r.leftRequires:r.rightRequires))return;
      if(!r.unify?.length)return r.index?(left?r.index.left(a.input):r.index.right(a.input)):any;
      const parts:KeyPart[]=[];
      for(const eq of r.unify){const v=read(a,left?eq.left:eq.right);if(v===undefined||v===null)return;parts.push(v);}
      if(r.index){const v=left?r.index.left(a.input):r.index.right(a.input);if(v===undefined)return;parts.push(v);}
      return key(parts);
    }
    const geometry=new Map<PhysicalBoxes,ReturnType<typeof boxedDomain>>(),boxAllow=new Map<P,(s:number,e:number)=>boolean>();
    for(const b of pairBoxes){const a=boxesObserved.get(b.opening),c=boxesObserved.get(b.closing);if(a&&c){const d=boxedDomain(tokenCount,a,c);if(d.size)geometry.set(b,d);}}
    for(const [p,b] of boxedPorts){const d=geometry.get(b);if(d)boxAllow.set(p,d.admits);}
    const outside=(p:P,s:number,e:number)=>{const f=boxAllow.get(p);return !!f&&!f(s,e);};
    const pairs=new Map<RegisteredRule,ReturnType<typeof demandedSeams<State>>>();
    const boxed=hasPhysicalNomination&&geometry.size,hasHint=!!seeded&&influence.possible(seeded);
    const stages=hasHint?(boxed?hintedPairs:hinted):(boxed?staged:naked);
    for(let strata=0;strata<stages.length;strata++){const stage=stages[strata],unaryBy=stage.unary,byLeft=stage.byLeft,byRight=stage.byRight;
    if(strata){posts.length=0;for(let end=1;end<charts.length;end++)if(charts[end])for(const start of charts[end]!.keys())(spans[end]??=new Order()).push(-start);}
    if(needed)for(const p of stage.demands)for(let i=0;i<tokenCount;i++)expect(i,p);
    for(let end=1;end<=tokenCount;end++){
      const queue=spans[end];if(!queue)continue;
      while(queue.size){const start=-queue.pop(),cell=charts[end]!.get(start)!;
        // Only actually populated intervals exist. A right child's newly
        // produced binary mother has an earlier start and is visited later.
        if(unaryBy.size){const todo=new Order(),seen=new Set<P>();
          for(const p of cell.keys())if(unaryBy.has(p)){todo.push(rank.get(p)!);seen.add(p);}
          while(todo.size){const p=order[todo.pop()];for(const r of unaryBy.get(p)??[]){
            if(outside(r.out,start,end)||needed&&!needed[start]?.has(r.out)||r.atStart&&start!==0||r.atEnd&&end!==tokenCount||r.fromBoundary&&localStarts.get(r.fromBoundary)![end]!==start||r.fromRegion&&!inRegion(r.fromRegion,start,end)||crosses(r.scopes,start,end))continue;
            for(const a of cell.get(p)!.values()){if(!satisfies(a,r.requires))continue;
              if(r.kind==="observe"){
                const row=evidence.get(r.evidence);if(!row)continue;
                for(const b of (r.at==="end"?row.ends.get(end):row.starts.get(start))??[]){
                  if(b.input.start>start||b.input.end<end||r.at==="exact"&&b.input.end!==end)continue;
                  metrics.unaryAttempts++;const value=r.apply(a.input,b.input);if(value===undefined)continue;metrics.accepted++;
                  offer(r.out,start,end,value,a.fact.score+(r.weight??0),{kind:"binary",rule:r.id,left:a.fact,right:b.fact},
                    {local:"3"+id(r.id),left:a.tie,right:b.tie},r.realize?facet=>r.realize!(facet,child(a,"left",r.selectedInputs),child(b,"right",r.selectedInputs)):undefined,a,b,r.selectedInputs);
                }
                if(!cell.has(r.out))continue;
              }else{
                metrics.unaryAttempts++;const value=r.apply(a.input);if(value===undefined)continue;const spec=pairedRelations.get(r);
                if(spec){const source=a.fact.proof;
                  if(source.kind!=="lexical"||!source.vocabularyMatch)continue;
                  const original=(source.vocabularyMatch as {row:object}).row,other=cell.get(spec.reverse);
                  if(typeof original!=="object"||original===null||!other)continue;
                  let ending:State|undefined;for(const s of other.values()){const e=s.fact.proof;
                    if(e.kind==="lexical"&&e.vocabularyMatch&&(e.vocabularyMatch as {row:object}).row===original){ending=s;break;}}
                  if(!ending)continue;metrics.seriesQueries++;const chosen=pairs.get(r)?.query(start,end);if(!chosen)continue;metrics.accepted++;
                  offer(r.out,start,end,value,a.fact.score+chosen.score+(r.weight??0),{kind:"paired-series",rule:r.id,demand:a.fact,closing:ending.fact,selected:()=>chosen.selected().map(e=>e.value.fact)},
                     {local:"4"+id(r.id),left:a.tie},()=>spec.realize(chosen.selected().map(e=>({marker:e.marker,selected:e.value.selected}))),a,undefined,"none",chosen.declaredCoverage);
                }else{metrics.accepted++;
                offer(r.out,start,end,value,a.fact.score+(r.weight??0),{kind:"unary",rule:r.id,input:a.fact},
                  {local:"1"+id(r.id),left:a.tie},r.realize ? facet=>r.realize!(facet,child(a,"left",r.selectedInputs)):undefined,a,undefined,r.selectedInputs);}
              }
              if(unaryBy.has(r.out)&&!seen.has(r.out)){todo.push(rank.get(r.out)!);seen.add(r.out);}
            }
          }}
        }
        for(const [p,states] of cell) {
          for(const r of byRight.get(p)??[]){if(r.atEnd&&end!==tokenCount||r.unlessFollowedBy&&hasContinuation(r.unlessFollowedBy,end)||r.withoutEnclosureSeam&&geometry.get(r.withoutEnclosureSeam)?.edgeAt(start)||r.indivisibleAtSplit&&interior(r.indivisibleAtSplit,start))continue;
            const buckets=posts[start]?.get(r);if(!buckets)continue;
            for(const right of states.values()) {
              const matched=match(r,right,false);if(matched===undefined)continue;metrics.indexedLookups++;
              for(const left of buckets instanceof DisjointPosting?buckets.candidates(right.input.value,metrics):buckets.get(matched)??[]){if(outside(r.out,left.input.start,end)||r.fromBoundary&&localStarts.get(r.fromBoundary)![end]!==left.input.start||r.fromRegion&&!inRegion(r.fromRegion,left.input.start,end)||crosses(r.scopes,left.input.start,end))continue;metrics.binaryAttempts++;
                const value=r.apply(left.input,right.input);if(value===undefined)continue;metrics.accepted++;
                offer(r.out,left.fact.start,end,value,left.fact.score+right.fact.score+(r.weight??0),
                  {kind:"binary",rule:r.id,left:left.fact,right:right.fact},
                  {local:"2"+id(r.id)+start+":",left:left.tie,right:right.tie},r.realize ? facet=>r.realize!(facet,child(left,"left",r.selectedInputs),child(right,"right",r.selectedInputs)):undefined,left,right,r.selectedInputs,
                    r.declaredArgument?selectedArgumentCoverage(r.declaredArgument,left,right):undefined);
              }
            }
          }
          for(const r of byLeft.get(p)??[]){if(needed&&!needed[start]?.has(r.out)||r.atStart&&start!==0||r.fromBoundary&&localStarts.get(r.fromBoundary)![end]!==start)continue;
            const row=posts[end]??=new Map();let buckets=row.get(r);if(!buckets){const support=indexedSupports.get(r);row.set(r,buckets=support?new DisjointPosting<State>(support):new Map());}
            for(const a of states.values()){const matched=match(r,a,true);
              if(matched!==undefined){if(buckets instanceof DisjointPosting)buckets.add(a.input.value,a);else append(buckets,matched,a);expect(end,r.right);metrics.indexedPostings++;}}
          }
        }
      }
    }
    if(hasHint&&stage===primed&&hints.size)inRegion=compileRegions(regions,localStarts,covered,tokenCount,hardEvidence,suffixes,hints);
    if(stage.build.length){const cache=new Map<P,State[]>();for(const p of stage.demands)cache.set(p,[]);
     for(const cells of charts)if(cells)for(const cell of cells.values())for(const [p,states] of cell){const list=cache.get(p);if(list)for(const s of states.values())list.push(s);}
     for(const r of stage.build){const p=pairedRelations.get(r)!,arcs:InputArc<State>[]=[];
      for(const m of [false,true])for(const s of cache.get(m?p.link:p.stem)!){if(!m&&s.input.value[p.stemKey]!==p.value)continue;
       arcs.push({from:s.fact.start,to:s.fact.end,marker:m,value:s,score:s.fact.score,declaredCoverage:s.fact.declaredCoverage});}
      const domain=geometry.get(p.boxes);if(!domain)continue;const index=demandedSeams(arcs,(a,b)=>compare(a.tie,b.tie),domain);pairs.set(r,index);
      metrics.seriesArcs+=index.arcs;metrics.seriesVisited+=index.crossVisits;metrics.seriesStored+=index.indexedStates;}
    }}
    function at<T,R>(p:Port<T,R>,start:number,end:number): readonly Constituent<R>[] {
      const states=charts[end]?.get(start)?.get(p);if(!states)return [];
      const values=[...states.values()];values.sort((a,b)=>(a.fact.unanalysed??0)-(b.fact.unanalysed??0)||compareSelectedSources(a.fact.declaredCoverage??0,b.fact.declaredCoverage??0,a.fact.score,b.fact.score)||
        compare(a.tie,b.tie));
      return values.map(s=>s.fact);
    }
    return {metrics, at, best<T,R>(p:Port<T,R>):Constituent<R>|undefined {return at(p,0,tokenCount)[0];}};
  }};
}
