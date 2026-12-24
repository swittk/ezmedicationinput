import {it,expect} from "vitest";
import {requireLexicalWork} from "../../src/composition/bounded";
import {unitGrammar,doseUnitTerm} from "../../src/composition/grammar/quantity/unit";
import {certifiedMealVectorGrammar} from "../../src/composition/grammar/temporal/meal-vector";
import {originalReceipts} from "../../src/composition/registered-source";
import {declaredDoseUnitAt} from "../../src/hpsg/lexical-classes";
import {lexInput} from "../../src/lexer/lex";
import {LexKind} from "../../src/lexer/token-types";
import type {Token} from "../../src/parser-state";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {parseSig,calculateTotalUnits} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
it("stored original positions and unit receipts have independently bounded recognition/intake and recover actual multiword/source semantics",()=>{
 const report=requireLexicalWork({lexicalPorts:[...unitGrammar.lexicalPorts,...certifiedMealVectorGrammar.lexicalPorts]});
 expect(report.supported).toBe(true);
 expect(Object.fromEntries(report.ports.map(p=>[p.id,p.work?.basis]))).toMatchObject({
  "quantity.original-dose-unit":"indexed-original-endpoints","quantity.dotted-dose-unit":"indexed-original-endpoints",
  "quantity.unit-determiner":"indexed-token-run","quantity.original-unit-start":"token-record","meal-vector.original-positions":"token-record"
 });
 // The new source nominates only the first original token, never a
 // complete multiword unit or a second dose. The existing Unit owns its end.
 const sample="1-0-1 of a tablet",t=tokenize(sample,{enableMealDashSyntax:true}),facts=originalReceipts(unitGrammar.lexicalPorts,{tokens:t,state:new ParserState(sample,t),limit:t.length,options:{enableMealDashSyntax:true}});
 const starts=facts.filter(f=>f.port.id==="quantity.original-unit-start");expect(starts.length).toBeGreaterThan(0);
 for(const h of starts){expect(h.end).toBe(h.start+1);expect(t[h.start].originalDoseUnit).toBeDefined();expect(h.selectedResult?.value).toBeUndefined();}
 const units={"แคปพิเศษ":"cap","แคปพิเศษมาก":"tab","ช้อนยาพิเศษ":"tsp"};
 const opts={unitMap:units,enableMealDashSyntax:true} as const;
 for(const [s,unit] of [["1-0-1 of a tablet","tab"],["1-0-1 แคปพิเศษ","cap"],["1-0-1 แคปพิเศษมาก","tab"],["1-0-1 of whole drops","drop"],["1-0-1 mg/kg","mg/kg"]] as const){
  const p=parseSig(s,opts);expect(p.meta.leftoverText).toBeFalsy();
  for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext])expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({unit,totalUnits:4});
 }
 for(const s of ["1-0-1 แคป พิเศษมาก","1-0-1 ช้อนยาพิเศษ","1-0-1 of unknown"]){
  const p=parseSig(s,{...opts,allowHouseholdVolumeUnits:false});expect(p.meta.leftoverText).toBeTruthy();expect(p.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
 }
 const original="2027-01-04, 0-0-0, 1-0-2 of a tablet";
 for(const enabled of [true,false]){
  const options={...opts,enableMealDashSyntax:enabled},tokens=tokenize(original,options);
  const receipts=originalReceipts([...unitGrammar.lexicalPorts,...certifiedMealVectorGrammar.lexicalPorts],{state:new ParserState(original,tokens),tokens,limit:tokens.length,options,dateSpans:[]});
  expect(receipts.filter(x=>x.port.id==="meal-vector.original-positions").map(r=>(r.source as {text:string}).text)).toEqual(enabled?["1-0-2"]:[]);
 }
 const revised={...opts,unitMap:{...units,"แคปพิเศษ":"mL"}};expect(parseSig("1-0-1 แคปพิเศษ",revised).fhir[0].doseAndRate?.[0]?.doseQuantity?.unit).toBe("mL");
});
it("a long contiguous source never scans its unrelated remaining suffix to recognize a fixed configured unit",()=>{
 for(const n of [8,32,128,512]){
  let reads=0;const tokens:Token[]=Array.from({length:n},(_,i)=>({original:"x",lower:"x",kind:LexKind.Word,index:i,sourceStart:i,sourceEnd:i+1,surfaceIndices:[i],get sourceText(){reads++;return "x";}}));
  const options={unitMap:Object.freeze({xy:"tab",xyz:"cap"})};for(let i=0;i<n;i++)expect(declaredDoseUnitAt({tokens,options},i,true)).toBeUndefined();
  expect(reads).toBeLessThanOrEqual(2*n);
 }
 const opts={enableMealDashSyntax:true,unitMap:{x:"tab"}},tokens=lexInput("1-0-1 x",opts);
 expect(tokens[tokens.length-1].originalDoseUnit).toMatchObject({unit:"tab"});
});
