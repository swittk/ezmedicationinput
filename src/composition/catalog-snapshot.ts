// Catalogs are plain typed terminology data. Revisions are not guessed from
// mutable caller object identity. Preserve original meaning and reachable
// ordering while taking an owned snapshot; never freeze or mutate the caller.
type Dictionary=Record<string,unknown>;
type Entry={keys:string[];values:unknown[];snapshot:object;immutable:boolean};
const saved=new WeakMap<object,Entry>();
export function catalogSnapshot(input:object):object {
  const visited=new WeakMap<object,{snapshot:object;immutable:boolean}>();
  function read(value:object):{snapshot:object;immutable:boolean}{
    const old=saved.get(value);
    if(old?.immutable)return old;
    const known=visited.get(value);
    if(known)return known;
    const keys=Object.keys(value),values:unknown[]=[];
    let same=!!old&&keys.length===old.keys.length,immutable=Object.isFrozen(value);
    for(let i=0;i<keys.length;i++){
      const key=keys[i],raw=(value as Dictionary)[key];
      let item=raw;
      if(raw!==null&&typeof raw==="object"){const child=read(raw);item=child.snapshot;immutable=immutable&&child.immutable;}
      values.push(item);
      if(same&&(old!.keys[i]!==key||!Object.is(old!.values[i],item)))same=false;
    }
    if(same){old!.immutable=immutable;visited.set(value,old!);return old!;}
    const snapshot:object=Array.isArray(value)?new Array(value.length):Object.create(null);
    for(let i=0;i<keys.length;i++)Object.defineProperty(snapshot,keys[i],{value:values[i],enumerable:true});
    Object.freeze(snapshot);
    const result={keys,values,snapshot,immutable};saved.set(value,result);visited.set(value,result);return result;
  }
  return read(input).snapshot;
}
