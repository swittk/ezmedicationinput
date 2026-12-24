import {it,expect} from "vitest";
import {families,inspectConfigured} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {classified,countWitness,counted,notCounted} from "../reconstruction/classified-count-witness";
import {occurrenceCount} from "../../src/composition/grammar/quantity/occurrence-count";
it("certifies the complete extended grammar on the original classified and opposing EN/TH inputs",()=>{
 const inspect=inspectConfigured([...families,countWitness]);
 for(const [text,locale,n] of [...counted,...notCounted]){
  const options={locale},tokens=tokenize(text,options),source=inspect({tokens,state:new ParserState(text,tokens),limit:tokens.length,options});
  expect(source.certificate().supported,text).toBe(true);
  expect(source.chart([classified,occurrenceCount]).best(classified)?.value,text).toBe(n);
 }
});
