import type {Grammar} from "../../src/composition/kernel";
import type {checkBoundedGrammar} from "../../src/composition/bounded";
import {lexicalDeclaration} from "../../src/composition/lexical-reading";
/** Independent width/per-origin witness for finite registered indication grammar. */
export function recipientSourceEnvelope(g:Grammar,c:ReturnType<typeof checkBoundedGrammar>){
 const headInputs=g.lexicalPorts.filter(p=>p.id.startsWith("action.vocabulary."));
 const originalPerStart=headInputs.reduce((t,p)=>t+lexicalDeclaration(p)!.v.perStart!,0);
 const x=c.global.find(x=>x.port==="product.open-recipient")!.via.match(/W=(\d+)/);if(!x)throw Error("No finite local recipient width");
 const width=Number(x[1]);const pre=g.phraseRules.find(r=>r.id==="indication.fronted");
 const prefix=pre?.kind==="binary"?Number(c.global.find(x=>x.port===pre.left.id)?.via.match(/W=(\d+)/)?.[1]):0;
 const ordinaryPostposed=g.phraseRules.some(r=>r.id==="indication.postposed")?1:0;
 const narrowed=g.phraseRules.some(r=>r.id==="indication.medication-verbal-complement")?1:0;
 // Prefix at most once; its spelling shifts the actual head right, not its
 // provenance. A post-verbal affirmative complement can replace intrinsic
 // polarity with none at its own initial endpoint. The ordinary postposed
 // indication preserves original polarity but sets qualified; that is a
 // separate possible endpoint reading. Neither postposed class can coexist with
 // the prefix because both discharge the same previously unoccupied slot.
 return {upper:originalPerStart*(1+prefix+ordinaryPostposed+narrowed)*width,width,prefix,originalPerStart};
}
