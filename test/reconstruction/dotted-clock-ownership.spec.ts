import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import {configuredFamily} from "../../src/composition/runtime-registry";
import {certifiedTemporalGrammar} from "../../src/composition/grammar/temporal/certified";
import {originalReceipts} from "../../src/composition/registered-source";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
const options={locale:"th"};
it("offers a registered abbreviation and its sharing nucleus only at its original period",()=>{
 const port=configuredFamily(certifiedTemporalGrammar,options).lexicalPorts.find(x=>x.id==="time.selected-clock-unit")!;
 const widths=(s:string)=>{const tokens=tokenize(s,options),ctx={tokens,limit:tokens.length,state:new ParserState(s,tokens),options,dateSpans:[]};
  return originalReceipts([port],ctx).map(f=>f.end-f.start).sort();};
 expect(widths("08:00 น.")).toEqual([1,2]);
 expect(widths("08:00 น")).toEqual([]);
 expect(widths("08:00 น,")).toEqual([]);
 expect(widths("08:00 นาฬิกา")).toEqual([1]);
});
it("a genuine final clock abbreviation can also terminate a medication without admitting a phantom amount",()=>{
 const s="รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 น. รับประทาน 2 เม็ด เวลา 12:00 น.";
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
 const check=(w:any)=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(m.map(a=>[a.amounts[0].quantity.value,a.schedule?.recurrence?.clocks])).toEqual([[1,["08:00:00","20:00:00"]],[2,["12:00:00"]]]);
  expect(calculateTotalUnits({dosage:w,from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d"}).totalUnits).toBe(8);
 };
 const labels=new Set<string>();for(const w of wires(parseSig(s,options))){check(w);for(const locale of ["th","en"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(labels.has(label))continue;
  labels.add(label);for(const z of wires(parseSig(label,{locale})))check(z);
 }}
});
