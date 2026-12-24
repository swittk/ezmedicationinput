import {expect} from "vitest";
import {families,inspectConfigured} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {classified,countWitness,counted,notCounted} from "../reconstruction/classified-count-witness";
import {occurrenceCount} from "../../src/composition/grammar/quantity/occurrence-count";
/** Each locale installs a distinct complete extended grammar. Keep these large
 * authoring proofs in independently isolated suites, not one retained cache. */
export function verifyClassifiedOccurrenceSource(selectedLocale:"en"|"th"){
 const inspect=inspectConfigured([...families,countWitness]);
 for(const [text,locale,n] of [...counted,...notCounted]){
  if(locale!==selectedLocale)continue;
  const options={locale},tokens=tokenize(text,options),source=inspect({tokens,state:new ParserState(text,tokens),limit:tokens.length,options});
  expect(source.certificate().supported,text).toBe(true);
  expect(source.chart([classified,occurrenceCount]).best(classified)?.value,text).toBe(n);
 }
}
