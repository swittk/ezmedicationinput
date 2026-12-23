import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
import {recognize} from "../../src/composition/registry";import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {originalSigned} from "../../src/composition/grammar/directive-scope/signed-result";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:7,eventClock:{NOON:"12:00"}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
it.each([
 ["On Monday do not take 3 tablets at 20:00. Take 2 tablets at noon.",14,"12:00"],
 ["On Monday, do not take 3 tablets at 20:00. Take 2 tablets at noon.",14,"12:00"],
 ["Take 2 tablets at noon. At 20:00 do not take 3 tablets on Monday.",14,"12:00"],
 ["Take 3 tablets at 08:00. On Monday do not take 3 tablets at 20:00.",21,"08:00"],
 ["Do not take 3 tablets at 20:00 on Monday. Take 2 tablets at noon.",14,"12:00"],
 ["On Monday do not take 3 tablets at 20:00.",0,undefined]
] as const)("a bounded original signed owner keeps both calendar and time of day without acquiring the independent regimen: %s",(text,units,clock)=>{
 const p=parseSig(text);expect(p.meta.leftoverText).toBeFalsy();
 const check=(w:ReturnType<typeof wires>[number],s:string)=>{
  const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  const negatives=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
  expect(negatives,s).toHaveLength(1);const args=negatives[0].args;
  expect(args.filter(x=>x.role==="amount").map(x=>x.quantity?.value),s).toEqual([3]);
  expect(args.filter(x=>x.role==="time").map(x=>x.normalized).sort(),s).toEqual(["20:00:00","mon"]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits,s).toBe(units);
  const due=nextDueDoses(w,q).map(t=>t.slice(11,16));expect(due,s).toEqual(clock?Array(7).fill(clock):[]);
 };
 for(const w of wires(p)){check(w,text);for(const locale of ["en","th"]){const s=formatSig(w,"long",{locale,realizationMode:"normalized"});
  const f=parseSig(s,{locale});expect(f.meta.leftoverText,s).toBeFalsy();for(const fresh of wires(f))check(fresh,s);}}
});
it("an added negative-fringe Time cannot overwrite an already occupied role, steal across punctuation, or discard an overt affirmative counterpart",()=>{
 for(const text of ["At noon do not take 3 tablets at bedtime","On Monday do not take 3 tablets on Tuesday","On Monday. Do not take 3 tablets at noon"]){
  const tokens=tokenize(text),g=recognize({tokens,limit:tokens.length,state:new ParserState(text,tokens)});
  expect(g.at(originalSigned,0,tokens.length),text).toHaveLength(0);
 }
 for(const w of wires(parseSig("On Monday, take 3 tablets at 20:00. Take 2 tablets at noon."))){
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(17);
  expect(nextDueDoses(w,q).some(t=>t.startsWith("2027-01-04T20:00"))).toBe(true);
 }
});
