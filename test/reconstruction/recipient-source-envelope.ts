import type {Grammar} from "../../src/composition/kernel";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {lexicalDeclaration} from "../../src/composition/lexical-reading";
/** Independent width/per-origin witness for finite registered indication grammar. */
export function recipientSourceEnvelope(g:Grammar,c:ReturnType<typeof checkBoundedGrammar>){
 const headInputs=g.lexicalPorts.filter(p=>p.id.startsWith("action.vocabulary."));
 const originalPerStart=headInputs.reduce((t,p)=>t+lexicalDeclaration(p)!.v.perStart!,0);
 // A genuine terminal list can exceed the width of its short phrase. Compute
 // the finite-only cohort independently, without that registered production.
 const terminal=g.phraseRules.some(r=>r.id==="indication.governed-coordination");
 const ordinary=terminal?checkBoundedGrammar({...g,phraseRules:g.phraseRules.filter(r=>r.id!=="indication.governed-coordination")}):c;
 const widthOf=(id:string)=>{const w=ordinary.global.find(x=>x.port===id)?.via.match(/W=(\d+)/);if(!w)throw Error("No finite ordinary source width for "+id);return Number(w[1]);};
 const width=widthOf("product.open-recipient");
 const pre=g.phraseRules.find(r=>r.id==="indication.fronted");
 const prefix=pre?.kind==="binary"?widthOf(pre.left.id):0;
 const ordinaryPostposed=g.phraseRules.some(r=>r.id==="indication.postposed")?1:0;
 const narrowed=g.phraseRules.some(r=>r.id==="indication.medication-verbal-complement")?1:0;
 // Prefix at most once; its spelling shifts the actual head right, not its
 // provenance. A post-verbal affirmative complement can replace intrinsic
 // polarity with none at its own initial endpoint. The ordinary postposed
 // indication preserves original polarity but sets qualified; that is a
 // separate possible endpoint reading. Neither postposed class can coexist with
 // the prefix because both discharge the same previously unoccupied slot.
 const ordinaryUpper=originalPerStart*(1+prefix+ordinaryPostposed+narrowed)*width;
 if(!terminal)return {upper:ordinaryUpper,width,prefix,originalPerStart};
 // A selected terminal indication occupies its own slot. Every remaining
 // original modifier can occur on either side, but only once. A material
 // taken as a direct ingested object cannot receive a prepared dose; a
 // licensed accompaniment remains possible on an original drug recipient.
 // A genuine drug noun can attach to the lexical head exactly once, never
 // after another modifier, never creating another original operand.
 const theme=g.phraseRules.some(r=>r.id==="action.govern-medication-theme")?widthOf("action.product-noun-phrase"):0;
 const head=widthOf("action.finite-head")+theme;
 const roles=[widthOf("anatomy.licensed-complement"),widthOf("action.route-term")];
 if(g.phraseRules.some(r=>r.id==="action.select-material-oblique"))roles.push(widthOf("material.governed-substance"));
 const manner=g.lexicalPorts.find(p=>p.id==="manner.original-operand");
 if(manner){const w=lexicalDeclaration(manner)!.v.maxWidth;if(w===null)throw Error("No finite registered method-manner width");roles.push(w);}
 let rects=[{near:head,far:0}];
 for(const width of roles)rects=rects.flatMap(({near,far})=>[{near:near+width,far},{near,far:far+width}]);
 let placements=0,last=-1;
 for(const h of rects.sort((a,b)=>a.near-b.near)){placements+=(h.near-last)*(h.far+1);last=h.near;}
 const fence=c.fencedExtentEvidence.find(e=>e.rule==="product.fill-open-recipient"&&e.side==="right");
 if(!fence||fence.variable.length!==1)throw Error("No unique registered source-boundary class");
 if(typeof fence.variable[0].roots!=="number"||fence.variable[0].roots>originalPerStart || fence.variable[0].endpoints>placements)
  throw Error("The terminal recipient admits an independent shifted source or second role discharge");
 return {upper:ordinaryUpper+originalPerStart*placements,width,prefix,originalPerStart};
}
