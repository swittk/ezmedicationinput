import type {Grammar} from "../../src/composition/kernel";
import type {Certificate} from "../../src/composition/bounded";
import {lexicalDeclaration} from "../../src/composition/lexical-reading";
import {shapes} from "../../src/composition/shape";
type Rect={near:number;far:number};
/** Independent clinical geometry challenge. Start with authentic declared
 * constituent widths, not the reported product-recipient bucket or a copy of
 * the grammar with real productions removed. A numerical width is required
 * for every non-pivot operand charged below. */
export function recipientSourceEnvelope(g:Grammar,c:Certificate){
 const rules=new Map(g.phraseRules.map(r=>[r.id,r]));
 const wr=new Map(c.global.map(r=>[r.port,r.finiteSourceWidth]));
 const widthOf=(id:string)=>{
  const src=g.lexicalPorts.find(p=>p.id===id);
  const lexicalOnly=src&&!g.phraseRules.some(r=>r.out===src);
  const w=Number(lexicalOnly?lexicalDeclaration(src!)?.v.maxWidth:wr.get(id));
  if(!Number.isSafeInteger(w)||w<1)throw Error("No original finite operand width for "+id);return w;
 };
 const rightWidth=(...ids:string[])=>Math.max(0,...ids.map(id=>{const r=rules.get(id);return r?.kind==="binary"?widthOf(r.right.id):0;}));
 const originalPerStart=g.lexicalPorts.filter(p=>p.id.startsWith("action.vocabulary.")).reduce((t,p)=>{
  const count=lexicalDeclaration(p)?.v.perStart;if(typeof count!=="number")throw Error("Unbounded original head source");return t+count;},0);
 const join=rules.get("product.fill-open-recipient");if(join?.kind!=="binary")throw Error("Missing authentic product/recipient");
 const layout=shapes.get(join.right)?.layout;if(!layout||Object.keys(layout).sort().join(",")!=="negative,qualified,singularImmediate")
  throw Error("Reassess original recipient source geometry after a live role change");
 const cardinality=(k:string)=>{const d=layout[k];if(d.kind!=="finite")throw Error("Unbounded independent "+k+" selector");return d.values.length;};
 // No owner axis is live: differing hidden source derivations of the SAME
 // extent and exposed roles pack. A complete governed need has qualified=true.
 const groupReadings=cardinality("negative")*cardinality("singularImmediate"),ordinaryReadings=groupReadings*cardinality("qualified");
 const pre=rules.get("indication.fronted"),prefix=pre?.kind==="binary"?widthOf(pre.left.id):0;
 const head=widthOf("action.valence-head");
 // An explicitly selected, independently named or unknown product cannot
 // take another dose; only an actual generic or pronominal medication noun
 // keeps that original right, including its true determiner.
 const roles=[
  rightWidth("anatomy.select-argument","anatomy.agree-bound-route","anatomy.bind-available-route"),
  rightWidth("action.fill-route","action.unify-route","action.method-specific-route/fill"),
  rightWidth("action.select-material-oblique","action.select-incorporated-material"),
  rightWidth("action.discharge-method-bound-manner"),
  rules.has("action.govern-medication-theme")?widthOf("action.product-noun-phrase"):0,
  rightWidth("dimensional.runtime-before-quantity","dimensional.flow-elapsed-course")
 ];
 // A purpose that is not itself a need is selected only while the owner's
 // indication slot is unoccupied. It therefore cannot move beyond the
 // governed variable indication. All remaining authentic roles can occur
 // once in either order. In particular, an infusion runtime is distinct from
 // a Route, and an explicitly stated purpose is distinct from an indication.
 const purpose=rightWidth("action.select-therapeutic-purpose");
 const before=head+purpose,ordinaryIndication=Math.max(prefix,rightWidth("indication.medication-verbal-complement"));
 const width=before+roles.reduce((a,b)=>a+b,0)+ordinaryIndication;
 const ordinaryUpper=ordinaryReadings*width;
 if(!rules.has("indication.governed-coordination"))return {upper:ordinaryUpper,width,prefix,originalPerStart};
 let rects:Rect[]=[{near:before,far:0}];
 for(const w of roles)if(w)rects=rects.flatMap(({near,far})=>[{near:near+w,far},{near,far:far+w}]);
 // The rectangles all have equal extent sum; the monotone far-side frontier
 // gives the size of their union, not the sum of overlapped rectangles.
 let placements=0,last=-1;
 for(const {near,far} of rects.sort((a,b)=>a.near-b.near)){placements+=(near-last)*(far+1);last=near;}
 const e=c.fencedExtentEvidence.find(x=>x.rule===join.id&&x.side==="right");
 if(!e||e.variable.length!==1||e.fixedWidth>width||typeof e.ordinaryRoots!=="number"||e.ordinaryRoots>ordinaryReadings)
  throw Error("Missing or excessive original recipient fixed/fenced witness "+JSON.stringify({width,ordinaryReadings,e}));
 const [pivot]=e.variable;
 if(typeof pivot.roots!=="number"||pivot.roots>groupReadings||pivot.endpoints>placements||
   pivot.rectangles.some(r=>!rects.some(box=>r.near<=box.near&&r.far<=box.far)))
  throw Error("Grouped recipient exceeds the independent source/role placement envelope");
 return {upper:ordinaryUpper+groupReadings*placements,width,prefix,originalPerStart};
}
