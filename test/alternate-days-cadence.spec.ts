import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";
import { parseSig as parse, importCanonicalCourse, formatSig, toFhirR5Dosages, calculateTotalUnits } from "../src";

describe("alternate days is the every-other-day cadence", () => {
  it.each([
    ["Take 1 tablet alternate days", "Take 1 tablet orally every other day."],
    ["Take 1 tablet on alternate days", "Take 1 tablet orally every other day."],
    ["Take 1 tablet on alternate days for 2 weeks", "Take 1 tablet orally every other day for 2 weeks."],
    ["Take 1 tablet in the morning on alternate days", "Take 1 tablet orally every other morning."],
  ])("%s", (input, expected) => {
    const out = parseSig(input) as any;
    expect(out.longText).toBe(expected);
    expect(out.fhir.timing.repeat).toMatchObject({ period: 2, periodUnit: "d" });
  });
});

it("keeps the authored cream, face and alternate-day cadence without inventing a quantity", () => {
  const wires=(text:string,locale?:string)=>{const p=parse(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));};
  const raw=wires("Apply cream on alternate days to the face"),labels=new Map<string,string>();
  for(const w of raw)for(const lang of ["en","th"])labels.set(formatSig(w,"long",{locale:lang,realizationMode:"normalized"}),lang);
  for(const w of [...raw,...Array.from(labels,([s,l])=>wires(s,l)).flat()]){
    const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations).find(r=>r.method?.coding?.[0]?.code==="738991002")!;
    expect(a.target?.coding?.[0]?.code).toBe("89545001");
    expect(a.syntax?.instructionGraph?.actions.flatMap(f=>f.args).some(n=>n.role==="material"&&n.coding?.code==="385099005")).toBe(true);
    expect(a.schedule?.recurrence).toMatchObject({period:2,periodUnit:"d"});
    expect(a.amounts?.length??0).toBe(0);
    expect(()=>calculateTotalUnits({dosage:w,from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:7,durationUnit:"d"})).toThrowError(expect.objectContaining({code:"missing-dose"}));
  }
});
