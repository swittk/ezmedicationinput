import {expect,it} from "vitest";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {families} from "../../src/composition/registry";
import {UncertifiedGrammar,boundedPort,deriveBinary,fromLeft} from "../../src/composition/bounded";
import {recipientSourceEnvelope} from "../reconstruction/recipient-source-envelope";
import {ownerOccurrence,negativeLicense,type NegativeLicense} from "../../src/composition/grammar/action/certified-ports";
import type {ClinicalAction} from "../../src/composition/grammar/action/terms";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import type {ParseOptions} from "../../src/types";
import type {Port} from "../../src/composition/kernel";
import type {GrammarFamily} from "../../src/composition/family";
type Receiver={negative:NegativeLicense;qualified:boolean;singularImmediate:boolean};
function actual(fs:readonly GrammarFamily[]){
 const g={lexicalPorts:fs.flatMap(f=>f.lexicalPorts),phraseRules:fs.flatMap(f=>f.phraseRules)};
 const r=g.phraseRules.find(r=>r.id==="product.fill-open-recipient");if(r?.kind!=="binary")throw Error("No product recipient");
 return {g,port:r.right as Port<Receiver,ClinicalAction>};
}
function install(fs:readonly GrammarFamily[]){
 const {g,port}=actual(fs);return {g,port,engine:compileBoundedGrammar(g)};
}
// Tests share only the original stock declarations. Edited clinic vocabularies
// and the deliberately invalid far-owner registration get their own verifier.
let stock:ReturnType<typeof install>|undefined;
function installed(fs:readonly GrammarFamily[]){return fs===families?(stock??=install(fs)):install(fs);}
function measure(fs:readonly GrammarFamily[],options:ParseOptions,text:string){
 const {g,port,engine}=installed(fs),c=engine.certificate,r=c.rows.find(r=>r.id==="product.fill-open-recipient")!;
 const upper=Number(r.rightBucket);expect(Number.isFinite(upper)).toBe(true);
 const envelope=recipientSourceEnvelope(g,c),{width,prefix,originalPerStart}=envelope;
 expect(upper).toBeLessThanOrEqual(envelope.upper);
 const t=tokenize(text,options),ctx={state:new ParserState(text,t),tokens:t,dateSpans:[],limit:t.length,options};
 const run=engine.parse(t.length,originalReceipts(g.lexicalPorts,ctx),undefined,t,ctx);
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
it("will not certify an opposite-end original owner as a local medication head, even when the original receiving valence remains unchanged",()=>{
 const {g,port}=actual(families),far=boundedPort<{owner:object;negative:NegativeLicense},ClinicalAction>("audit.far-unrestricted-owner",{owner:ownerOccurrence,negative:negativeLicense},{lexical:"span"});
 // The selected result returns the distant original head, while the live
 // receiving valence is copied intact. There is no live owner field on this
 // port: it belongs to the selected Action, not to a fabricated chart slot.
 const mix=deriveBinary({id:"audit.forged-receiver-endpoint",left:port,right:far,out:port,
    ...{selectedInputs:"right" as const},assign:{negative:fromLeft("negative"),qualified:fromLeft("qualified"),singularImmediate:fromLeft("singularImmediate")},realize:(_f,_orig,distant)=>distant.value});
 const bad={lexicalPorts:[...g.lexicalPorts,far],phraseRules:[...g.phraseRules,mix]};
 let refusal:unknown;try{compileBoundedGrammar(bad);}catch(e){refusal=e;}
 expect(refusal).toBeInstanceOf(UncertifiedGrammar);
 const proof=(refusal as UncertifiedGrammar).certificate;
 expect(proof.supported).toBe(false);
 expect(proof.rows.find(r=>r.id==="product.fill-open-recipient")?.rightBucket).toBe("unbounded");
});

it("prospectively bounds the actual role-filtered prepared recipient on long genuine grouped and hostile sources without any list length cap",()=>{
 const {g,port,engine}=installed(families),sourceCounts:number[]=[],chartMaxima:number[]=[],rightProof:number[]=[];
 for(const n of [1,2,4,8,16,32,64]){
  const symptoms=Array.from({length:n},(_,i)=>i%2?"fever":"headache").join(" or ");
  for(const sample of [
   {text:"Mix 1 sachet then drink as needed for "+symptoms,good:true},
   {text:"Mix 1 sachet then wash both eyes. Take 1 tablet as needed for "+symptoms,good:false},
   {text:"Mix 1 sachet then do not drink as needed for "+symptoms,good:false},
  ]){
   const text=sample.text,t=tokenize(text),ctx={state:new ParserState(text,t),tokens:t,dateSpans:[],limit:t.length};
   const rows=originalReceipts(g.lexicalPorts,ctx),c=engine.sourceCertificate(t.length,rows,t,ctx);
   const row=c.rows.find(r=>r.id==="product.fill-open-recipient")!;const limit=Number(row.rightBucket),chart=engine.parse(t.length,rows,undefined,t,ctx);
   let largest=0;for(let i=0;i<t.length;i++){let hits=0;for(let j=i+1;j<=t.length;j++)hits+=chart.at(port,i,j).length;largest=Math.max(largest,hits);}
   expect(largest).toBeLessThanOrEqual(limit);sourceCounts.push(Number(row.pairFactor));rightProof.push(limit);chartMaxima.push(largest);
   const selected=chart.best(completedUtterance)?.value;
   if(sample.good){const med=selected?.members?.find(m=>m.administration);expect(med.synsem.head.dose?.value).toBe(1);expect(med.synsem.valence.prn?.reasons?.length).toBe(n);}
   else expect(selected?.members?.some(m=>m.synsem.head.dose?.unit==="sachet")).toBeFalsy();
  }
 }
 console.log("original prepared pair certificates (ordinary, separate care, inhibitory × N1..64)",sourceCounts,"right prospective",rightProof,"actual right bucket maxima",chartMaxima);
});

it("charges a real long configured original head even with an unbounded suffix, without accepting an independent negative source",()=>{
 const h=Array.from({length:80},(_,i)=>i%2?"zavk":"brimk").join(" ");
 const options:ParseOptions={instructionActionMap:{[h]:{code:"original-long-drink",display:"custom sip",semanticClass:"administer",procedural:false,definesDose:true,acceptsAmount:true,administrationMethod:{code:"drink",system:"urn:example",display:"drink"}}}};
 const fs=families.map(f=>f.configured&&f.configured.catalogKeys.indexOf("instructionActionMap")!==-1?f.configured.using(options):f);
 const {g}=actual(fs),installed=compileBoundedGrammar(g),declaration=recipientSourceEnvelope(g,installed.certificate);
 expect(declaration.width).toBeGreaterThanOrEqual(80);
 const tail=" as needed for "+Array.from({length:64},(_,i)=>i%2?"fever":"headache").join(" or ");
 const values:number[]=[];
 for(const signed of [false,true]){
  const text="Mix 1 sachet then "+(signed?"do not ":"")+h+tail,tokens=tokenize(text,options),ctx={tokens,options,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  const facts=originalReceipts(g.lexicalPorts,ctx),proof=installed.sourceCertificate(tokens.length,facts,tokens,ctx);
  values.push(Number(proof.rows.find(r=>r.id==="product.fill-open-recipient")!.pairFactor));
  const actual=installed.parse(tokens.length,facts,undefined,tokens,ctx).best(completedUtterance)?.value;
  const dose=actual?.members.find(m=>m.administration)?.administration;
  if(signed)expect(dose).toBeUndefined();else{expect(dose?.quantity.value).toBe(1);expect(actual!.members[0].synsem.valence.prn?.reasons).toHaveLength(64);}
 }
 expect(values).toEqual([1,1]);console.log("configured 80-token true/negative recipient + 64 original reasons",declaration,values);
});
