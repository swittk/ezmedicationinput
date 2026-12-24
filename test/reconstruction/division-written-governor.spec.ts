import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import {originalReceipts} from "../../src/composition/registered-source";
import {divisorGrammar} from "../../src/composition/grammar/quantity-division/cardinality";

const from="2026-01-05T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",limit:4,durationValue:3,durationUnit:"d" as const};
function* readings(source:string){
 const raw=parseSig(source);
 for(const p of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(structuredClone(raw.fhirNext),"long",{locale,realizationMode:"normalized"}),{locale}))])
  for(const d of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])yield structuredClone(d);
}

it.each([
 ["รับประทาน 600 มก. ต่อวัน แบ่งเป็น 3 ครั้ง","แบ่งเป็น","written"],
 ["Take 600 mg daily ใน 3 doses","ใน","normalized"],
 ["Take 600 mg daily in 3 doses","in","written"],
] as const)("admits the registered original governor of %s without duplicating its spelling", (source,spelling,reading)=>{
 const tokens=tokenize(source,{}),state=new ParserState(source,tokens);
 const heads=originalReceipts(divisorGrammar.lexicalPorts,{state,tokens,limit:tokens.length,dateSpans:[]}).filter(f=>f.port.id.endsWith("-governor"));
 expect(heads.map(f=>f.port.id)).toEqual(["division."+reading+"-governor"]);
 const h=heads[0];expect(h.producer).toBe(h.port);
 expect(source.slice(tokens[h.start].sourceStart,tokens[h.end-1].sourceEnd)).toBe(spelling);
 for(const wire of readings(source)){
  const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
  expect(rows.map(r=>r.amounts?.[0]?.quantity?.value)).toEqual([200]);
  expect(rows[0].schedule?.recurrence).toMatchObject({frequency:3,period:1,periodUnit:"d"});
  expect(calculateTotalUnits({...q,dosage:wire})).toMatchObject({totalUnits:1800,unit:"mg"});
 }
});
it("preserves the separate source reading as an actual forbidden splitting action",()=>{
 for(const wire of readings("ห้ามแบ่ง บด เคี้ยว หรือละลาย.")){
  const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).map(a=>[a.predicate.lemma,a.polarity]))
   .toEqual(["split","crush","chew","dissolve"].map(l=>[l,"negate"]));
  expect(nextDueDoses(wire,q)).toEqual([]);
  expect(calculateTotalUnits({...q,dosage:wire}).totalUnits).toBe(0);
 }
});
