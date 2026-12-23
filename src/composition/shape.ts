/** Structural declarations have no clinical dependencies. A finite domain is
 * its actual table, not a claimed width. Only issued source atoms can occupy
 * an open axis; their original payload is never placed in the active chart. */
import { isVocabulary,type Vocabulary } from "./vocabulary";
export type LexicalExtent="unit"|"span"|Vocabulary;
export type Literal = string|number|boolean|null;
export type Domain={readonly kind:"finite";readonly values:readonly Literal[]}|{readonly kind:"origin"|"token"}|{readonly kind:"scalar";readonly type:"number"|"string"};
export type Layout=Readonly<Record<string,Domain>>;
export interface Shape { readonly layout:Layout;readonly lexical?:LexicalExtent }
export const shapes=new WeakMap<object,Shape>();
const domains=new WeakSet<object>();
export function oneOf(...values:Literal[]):Domain {
  const distinct=[...new Set(values)];if(!distinct.length||distinct.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw TypeError("Empty or non-finite literal domain");
  const d=Object.freeze({kind:"finite" as const,values:Object.freeze(distinct)});domains.add(d);return d;
}
export function original():Domain {const d=Object.freeze({kind:"origin" as const});domains.add(d);return d;}
/** A token occurrence is not a lexical reading. Its observable identity is
 * the one input coordinate. Distinct interpretations need their own typed
 * feature; all original provider proofs remain packed, never silently lost. */
export function tokenOccurrence():Domain {const d=Object.freeze({kind:"token" as const});domains.add(d);return d;}
export function observedScalar(type:"number"|"string"):Domain {const d=Object.freeze({kind:"scalar" as const,type});domains.add(d);return d;}
export function setShape(port:object,layout:Layout,lexical?:LexicalExtent){
  if(lexical!==undefined&&lexical!=="unit"&&lexical!=="span"&&!isVocabulary(lexical))throw TypeError("Unlicensed lexical table");
  if(Object.keys(layout).some(k=>!domains.has(layout[k])))throw TypeError("Unregistered active axis domain");
  shapes.set(port,{layout:Object.freeze({...layout}),lexical});
}
// This table grants no general payload access: the only operation exposed on
// two original finite-number witnesses is the declared order predicate.
const orderedValues=new WeakMap<object,number>();
export function witnessedAtMost(a:object,b:object):boolean{
  const l=orderedValues.get(a),r=orderedValues.get(b);
  return l!==undefined&&r!==undefined&&l<=r;
}
export function sourceAtoms(){
  const handles=new WeakMap<object,Map<Domain,Map<string,Map<object|undefined,object>>>>(),issued=new WeakMap<object,Domain>();
  const scalars=new Map<Domain,Map<string|number,object>>(),tokens=new Map<Domain,Map<number,object>>();
  const fresh=(d:Domain)=>{const a=Object.freeze(Object.create(null)) as object;issued.set(a,d);return a;};
  return (layout:Layout,raw:Record<string,unknown>,lexical?:{source:object;producer?:object;reading?:object;start:number;end:number})=>{
    if(!raw||Object.getPrototypeOf(raw)!==Object.prototype)throw TypeError("Active facet is not a plain record");
    const own=Reflect.ownKeys(raw),names=Object.keys(layout);
    if(own.length!==names.length)throw TypeError("Unexpected or missing active facet slot");
    const out:Record<string,unknown>={};
    for(const name of names){const d=layout[name],desc=Object.getOwnPropertyDescriptor(raw,name);
      if(!desc||!("value" in desc))throw TypeError("Undeclared active getter/slot "+name);
      let v=desc.value;
      if(d.kind==="finite"){if(d.values.indexOf(v)<0)throw TypeError("Value outside declared finite domain: "+name);}
      else if(lexical){const {source,start,end,producer}=lexical;
        if(d.kind==="scalar"){if(typeof v!==d.type||d.type==="number"&&!Number.isFinite(v))throw TypeError("Invalid witnessed scalar: "+name);
          let table=scalars.get(d);if(!table)scalars.set(d,table=new Map());let a=table.get(v);if(!a){a=fresh(d);table.set(v,a);if(typeof v==="number")orderedValues.set(a,v);}v=a;}
        else{
          if(v!==source)throw TypeError("Origin is not the licensed original lexical receipt: "+name);
          if(d.kind==="token"){if(end!==start+1)throw TypeError("A token origin requires its one original coordinate");
            let table=tokens.get(d);if(!table)tokens.set(d,table=new Map());let a=table.get(start);if(!a){a=fresh(d);table.set(start,a);}v=a;}
          else{const occurrence=lexical.reading??source;let byDomain=handles.get(occurrence);if(!byDomain)handles.set(occurrence,byDomain=new Map());
            let spans=byDomain.get(d);if(!spans)byDomain.set(d,spans=new Map());const extent=start+":"+end;
            let issuers=spans.get(extent);if(!issuers)spans.set(extent,issuers=new Map());
            let atom=issuers.get(producer);if(!atom){atom=fresh(d);issuers.set(producer,atom);}v=atom;}
        }
      }else if(!v||issued.get(v)!==d)throw TypeError("Unlicensed or fabricated origin/value: "+name);
      out[name]=v;
    }
    return out;
  };
}
