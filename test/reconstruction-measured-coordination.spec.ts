import { it,expect } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, nextDueDoses, calculateTotalUnits, toFhirR5Dosages } from "../src";
const A="take 1 tablet at 08:00",B="take 2 tablets at 12:00",C="take 4 tablets at 22:00",D="take 8 tablets at 06:00";
const day="2027-01-01";
it.each([
  {source:"Choose one: ("+A+"; "+B+") or "+C+".",expected:["08:00 12:00:3","22:00:4"]},
  {source:"Choose one: "+A+" or ("+B+"; "+C+").",expected:["08:00:1","12:00 22:00:6"]},
  {source:D+"; Choose one: "+A+" or ("+B+"; "+C+").",expected:["06:00 08:00:9","06:00 12:00 22:00:14"]},
  {source:"เลือกอย่างใดอย่างหนึ่ง: (รับประทาน 1 เม็ด เวลา 08:00; รับประทาน 2 เม็ด เวลา 12:00) หรือ รับประทาน 4 เม็ด เวลา 22:00.",expected:["08:00 12:00:3","22:00:4"]},
  {source:A+" or "+B+" or "+C+".",expected:["08:00:1","12:00:2","22:00:4"]}
])("preserves the declared group on every raw and own-label carrier: $source",({source,expected})=>{
  const original=parseSig(source).meta.canonical.course!;
  const labels=[source,...["en","th"].map(locale=>formatSig(original,"long",{locale,realizationMode:"normalized"}))];
  for(const label of labels){const p=parseSig(label);
    for(const carrier of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
      const members=importCanonicalCourse(carrier).stages.flatMap(s=>s.administrations);
      const choices=new Map<string,string>();
      for(const m of members)if(m.choice)choices.set(m.choice.branchId,m.choice.groupId);
      expect(choices.size).toBe(expected.length);expect(new Set(choices.values()).size).toBe(1);
      const readings=[];
      for(const [branch,group] of choices){const q={from:day+"T00:00:00Z",orderedAt:day+"T00:00:00Z",timeZone:"UTC",alternativeChoices:{[group]:branch}};
        const times=nextDueDoses(carrier,{...q,limit:6}).filter(t=>t.startsWith(day)).map(t=>t.slice(11,16));
        const total=calculateTotalUnits({dosage:carrier,...q,durationValue:1,durationUnit:"d"}).totalUnits;
        readings.push(times.join(" ")+":"+total);}
      expect(readings.sort()).toEqual([...expected].sort());
    }
  }
});
it("retains standalone parentheses and source order on two independent administrations",()=>{
  const p=parseSig("("+A+") and ("+B+").");
  expect(p.meta.canonical.course!.stages.flatMap(s=>s.administrations).map(a=>[a.amounts[0]?.quantity?.value,a.choice]))
    .toEqual([[1,undefined],[2,undefined]]);
});

it.each([
 "Take 1 tablet at 08:00, take 2 tablets at 12:00, take 4 tablets at 22:00.",
 "รับประทาน 1 เม็ด เวลา 08:00, รับประทาน 2 เม็ด เวลา 12:00, รับประทาน 4 เม็ด เวลา 22:00."
])("licenses a comma between two actual measured treatments, without making any optional: %s",text=>{
 const p=parseSig(text);for(const value of [p.meta.canonical.course!,p.fhir,p.fhirNext]){
  const rows=importCanonicalCourse(value).stages.flatMap(s=>s.administrations);
  expect(rows.map(r=>[r.amounts[0]?.quantity?.value,r.schedule?.recurrence?.clocks,r.choice])).toEqual([
   [1,["08:00:00"],undefined],[2,["12:00:00"],undefined],[4,["22:00:00"],undefined]]);
  expect(calculateTotalUnits({dosage:value,from:day+"T00:00:00Z",orderedAt:day+"T00:00:00Z",timeZone:"UTC",durationValue:1,durationUnit:"d"}).totalUnits).toBe(7);
 }
});
