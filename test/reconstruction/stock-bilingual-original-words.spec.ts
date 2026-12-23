import {it,expect} from "vitest";
import {parseSig,registerMedicationLocaleDetector,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
it("shares original medication words, not source language or calendar policy, in mixed stock SIGs",()=>{
 let calls=0;registerMedicationLocaleDetector({locale:"legacy-test",priority:1000,test:()=>{calls++;return true;}});
 const q={from:"2026-01-01T00:00:00Z",orderedAt:"2026-01-01T00:00:00Z",durationValue:365,durationUnit:"d" as const,timeZone:"UTC",limit:2};
 for(const [date,dateOrder,expected] of [["Oct 5 2026","MDY","2026-10-05"],["06/10/2026","MDY","2026-06-10"],["06/10/2026","DMY","2026-10-06"]] as const){
  const text="รับประทาน 1 เม็ด on "+date+" เวลา 08:00";
  const options={locale:"en-US",datePolicy:{referenceDate:"2026-09-27",dateOrder}};
  const tokens=tokenize(text,options),g=recognize.withSourceCertificate({state:new ParserState(text,tokens),tokens,limit:tokens.length,options});
  expect(g.sourceCertificate?.supported).toBe(true);expect(g.best(completedUtterance)).toBeDefined();
  const r=parseSig(text,options);
  expect(r.meta.leftoverText).toBeUndefined();
  for(const wire of [r.meta.canonical.course!,r.fhir,r.fhirNext,toFhirR5Dosages(r.fhirNext)]){
   const w=JSON.parse(JSON.stringify(wire));expect(nextDueDoses(w,q).map(d=>d.slice(0,16))).toEqual([expected+"T08:00"]);
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);}
 }
 expect(calls).toBe(0);
});
