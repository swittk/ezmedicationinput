/** Structural declarations have no clinical dependencies. A finite domain is
 * its actual table, not a claimed width. Only issued source atoms can occupy
 * an open axis; their original payload is never placed in the active chart. */
export type Literal = string|number|boolean|null;
export type Domain={readonly kind:"finite";readonly values:readonly Literal[]}|{readonly kind:"origin"};
export type Layout=Readonly<Record<string,Domain>>;
export interface Shape { readonly layout:Layout;readonly lexical?:"unit"|"span" }
export const shapes=new WeakMap<object,Shape>();
const domains=new WeakSet<object>();
export function oneOf(...values:Literal[]):Domain {
  const distinct=[...new Set(values)];if(!distinct.length||distinct.some(x=>typeof x==="number"&&!Number.isFinite(x)))throw TypeError("Empty or non-finite literal domain");
  const d=Object.freeze({kind:"finite" as const,values:Object.freeze(distinct)});domains.add(d);return d;
}
export function original():Domain {const d=Object.freeze({kind:"origin" as const});domains.add(d);return d;}
export function setShape(port:object,layout:Layout,lexical?:"unit"|"span"){
  if(Object.keys(layout).some(k=>!domains.has(layout[k])))throw TypeError("Unregistered active axis domain");
  shapes.set(port,{layout:Object.freeze({...layout}),lexical});
}
export function sourceAtoms(){
  const handles=new WeakMap<object,Map<Domain,object>>(),issued=new WeakMap<object,Domain>();
  return (layout:Layout,raw:Record<string,unknown>,lexicalSource?:object)=>{
    if(!raw||Object.getPrototypeOf(raw)!==Object.prototype)throw TypeError("Active facet is not a plain record");
    const own=Reflect.ownKeys(raw),names=Object.keys(layout);
    if(own.length!==names.length)throw TypeError("Unexpected or missing active facet slot");
    const out:Record<string,unknown>={};
    for(const name of names){const d=layout[name],desc=Object.getOwnPropertyDescriptor(raw,name);
      if(!desc||!("value" in desc))throw TypeError("Undeclared active getter/slot "+name);
      let v=desc.value;
      if(d.kind==="finite"){if(d.values.indexOf(v)<0)throw TypeError("Value outside declared finite domain: "+name);}
      else if(lexicalSource){
        if(v!==lexicalSource)throw TypeError("Origin is not the licensed original lexical receipt: "+name);
        let map=handles.get(v);if(!map)handles.set(v,map=new Map());
        let atom=map.get(d);if(!atom){atom=Object.freeze(Object.create(null)) as object;map.set(d,atom);issued.set(atom,d);}v=atom;
      }else if(!v||issued.get(v)!==d)throw TypeError("Unlicensed or fabricated origin: "+name);
      out[name]=v;
    }
    return out;
  };
}
