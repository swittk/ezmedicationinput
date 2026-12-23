import {expect,it} from "vitest";
import {families} from "../../src/composition/registry";
import {checkBoundedGrammar,boundedPort,deriveBinary,fromLeft,fromRight} from "../../src/composition/bounded";
import {lexicalDeclaration} from "../../src/composition/lexical-reading";
import {ownerOccurrence,negativeLicense,type NegativeLicense} from "../../src/composition/grammar/action/certified-ports";
import type {ClinicalAction} from "../../src/composition/grammar/action/terms";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import type {ParseOptions} from "../../src/types";
import type {Port} from "../../src/composition/kernel";
import type {GrammarFamily} from "../../src/composition/family";
type Owner={owner:object;negative:NegativeLicense;qualified:boolean};
function actual(fs:readonly GrammarFamily[]){
 const g={lexicalPorts:fs.flatMap(f=>f.lexicalPorts),phraseRules:fs.flatMap(f=>f.phraseRules)};
 const r=g.phraseRules.find(r=>r.id==="product.fill-open-recipient");if(r?.kind!=="binary")throw Error("No product recipient");
 return {g,port:r.right as Port<Owner,ClinicalAction>};
}
function measure(fs:readonly GrammarFamily[],options:ParseOptions,text:string){
 const {g,port}=actual(fs),c=checkBoundedGrammar(g),r=c.rows.find(r=>r.id==="product.fill-open-recipient")!;
 const upper=Number(r.rightBucket);expect(Number.isFinite(upper)).toBe(true);
 const headInputs=g.lexicalPorts.filter(p=>p.id.startsWith("action.vocabulary."));
 const originalPerStart=headInputs.reduce((t,p)=>t+lexicalDeclaration(p)!.v.perStart!,0);
 const x=c.global.find(x=>x.port===port.id)!.via.match(/W=(\d+)/);expect(x).toBeTruthy();
 const width=Number(x![1]);const pre=g.phraseRules.find(r=>r.id==="indication.fronted");
 const prefix=pre?.kind==="binary"?Number(c.global.find(x=>x.port===pre.left.id)?.via.match(/W=(\d+)/)?.[1]):0;
 const ordinaryPostposed=g.phraseRules.some(r=>r.id==="indication.postposed")?1:0;
 const narrowed=g.phraseRules.some(r=>r.id==="indication.medication-verbal-complement")?1:0;
 // Prefix at most once; its spelling shifts the actual head right, not its
 // provenance. A post-verbal affirmative complement can replace intrinsic
 // polarity with none at its own initial endpoint. The ordinary postposed
 // indication preserves original polarity but sets qualified; that is a
 // separate possible endpoint reading. Neither postposed class can coexist with
 // the prefix because both discharge the same previously unoccupied slot.
 expect(upper).toBeLessThanOrEqual(originalPerStart*(1+prefix+ordinaryPostposed+narrowed)*width);
 const t=tokenize(text,options),ctx={state:new ParserState(text,t),tokens:t,dateSpans:[],limit:t.length,options};
 const run=compileBoundedGrammar(g).parse(t.length,originalReceipts(g.lexicalPorts,ctx),undefined,t,ctx);
 // Compare true chart states at every original start ALL the way to end; not
 // just the final winner or the maximal reachable subset in the old suite.
 let widest=0,n=0,maxShift=0;
 for(let i=0;i<t.length;i++){
  let hits=0;
  for(let j=i+1;j<=t.length;j++){const rows=run.at(port,i,j);hits+=rows.length;if(rows.length)widest=Math.max(widest,j-i);
   for(const r of rows){const source=r.value.head!.source.first,h=t.indexOf(source)-i;expect(h).toBeGreaterThanOrEqual(0);expect(h).toBeLessThanOrEqual(prefix);maxShift=Math.max(maxShift,h);}}
  n=Math.max(n,hits);expect(hits).toBeLessThanOrEqual(upper);
 }
 expect(n).toBeGreaterThan(0);return {upper,width,originalPerStart,widest,n,maxShift};
}
it("recomputes true incidence when a registered clinical head exceeds the old stock recipient width",()=>{
 const stock=measure(families,{},"Mix 1 sachet and as needed for headache drink by mouth. Administer medication by mouth. Drink.");
 expect(stock.maxShift).toBeGreaterThan(0);
 const alias=Array.from({length:stock.width+8},(_,i)=>i%2?"zavk":"brimk").join(" ");
 const opts:ParseOptions={instructionActionMap:{[alias]:{code:"long-dose-recipient",display:"custom drink",semanticClass:"administer",procedural:false,definesDose:true,acceptsAmount:true,administrationMethod:{code:"drink",system:"urn:example",display:"drink"}}}};
 const fs=families.map(f=>f.configured&&f.configured.catalogKeys.indexOf("instructionActionMap")!==-1?f.configured.using(opts):f);
 const configured=measure(fs,opts,"Mix 1 sachet then "+alias+" by mouth");
 expect(configured.widest).toBeGreaterThan(stock.width);expect(configured.width).toBeGreaterThanOrEqual(configured.widest);
});
it("will not certify an opposite-end original owner as a local medication head, even when polarity comes from the right head",()=>{
 const {g,port}=actual(families),far=boundedPort<Pick<Owner,"owner"|"negative">,ClinicalAction>("audit.far-unrestricted-owner",{owner:ownerOccurrence,negative:negativeLicense},{lexical:"span"});
 const mix=deriveBinary({id:"audit.forged-receiver-endpoint",left:port,right:far,out:port,
    ...{selectedInputs:"right" as const},assign:{owner:fromRight("owner"),negative:fromLeft("negative"),qualified:fromLeft("qualified")},realize:(_f,_orig,distant)=>distant.value});
 const bad={lexicalPorts:[...g.lexicalPorts,far],phraseRules:[...g.phraseRules,mix]};
 const proof=checkBoundedGrammar(bad);
 expect(proof.rows.find(r=>r.id==="product.fill-open-recipient")?.rightBucket).toBe("unbounded");
 expect(proof.supported).toBe(false);expect(()=>compileBoundedGrammar(bad)).toThrow();
});
