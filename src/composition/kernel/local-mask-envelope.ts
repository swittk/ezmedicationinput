/** Source-conditioned certificate for the actually indexed disjoint-role join.
 * A 'risky' support includes the complete mask of some unbounded-width seed.
 * Two risky supports must overlap (checked by the caller), hence every actual
 * visited pair can be charged to its opposite row at most B times. Unlike a
 * per-side raw posting count, B never counts risky×risky products. */
export interface RoleSource{width:number;roles:readonly string[];begins:ReadonlySet<number>;ends:ReadonlySet<number>}
function nextPoint(n:number,set:ReadonlySet<number>){const a=new Int32Array(n+2);let at=n+1;for(let x=n+1;x>=0;x--){if(set.has(x))at=x;a[x]=at;}return a;}
export function localMaskEnvelope(n:number,ribbons:readonly (readonly number[])[],width:number,original:readonly RoleSource[],variable:readonly (readonly string[])[]){
 const absent=new Set<string>();for(const mask of variable)if(mask.length===1)absent.add(mask[0]);
 const sources=original.filter(s=>!s.roles.some(k=>absent.has(k))).map(s=>({...s,nextS:nextPoint(n,s.begins),nextE:nextPoint(n,s.ends)}));
 const starts=new Map<number,typeof sources>(),ends=new Set<number>();
 for(const s of sources){for(const i of s.begins){let rs=starts.get(i);if(!rs)starts.set(i,rs=[]);rs.push(s);}for(const i of s.ends)ends.add(i);}
 const initial=new Float64Array(n+1),final=new Float64Array(n+1);let probes=0,steps=0;
 for(const row of ribbons){const events:number[]=[];for(let i=0;i<row.length;i++)if(starts.has(row[i])||ends.has(row[i]))events.push(i);
  for(let ai=0;ai<events.length;ai++){const a=events[ai],start=row[a];if(!starts.has(start))continue;
   // Advance only to an actually possible new source endpoint. Each
   // occupied role can fund its maximum width once, not once per clock.
   const strong=new Map<string,number>();let reach=a;
   for(let ei=ai;ei<events.length&&events[ei]<=reach;ei++){steps++;
    const x=events[ei],end=row[x];for(const s of starts.get(end)??[]){const k=s.roles[0],old=strong.get(k)??0;if(s.width>old){
      strong.set(k,s.width);reach=Math.min(a+width,reach+s.width-old);}}
    if(x===a||!ends.has(end))continue;
    probes++;const all=new Set<string>(),left=new Set<string>(),right=new Set<string>();
    for(const s of sources){const x=s.nextS[start];if(x>=end||s.nextE[x+1]>end)continue;
     for(const k of s.roles){all.add(k);if(s.begins.has(start))left.add(k);if(s.ends.has(end))right.add(k);}}
    if(!left.size||!right.size)continue;
    // At least one true source role at EACH outer endpoint. The finite
    // first/last unions overapproximate their full original seed masks.
    // Inclusion-exclusion never enumerates subsets of independent slots.
    const both=new Set([...left,...right]).size,K=all.size;
    if(K>=52)return; // no exact native numeric envelope: keep honest symbolic proof
    const count=2**K-2**(K-left.size)-2**(K-right.size)+2**(K-both);
    initial[start]+=count;final[end]+=count;
    if(!Number.isSafeInteger(initial[start])||!Number.isSafeInteger(final[end]))return;
   }}}
 let start=0,end=0;for(let i=0;i<=n;i++){start=Math.max(start,initial[i]);end=Math.max(end,final[i]);}
 return {start,end,intervals:probes,steps};
}
