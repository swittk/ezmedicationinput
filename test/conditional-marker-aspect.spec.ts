import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import type { MedicationCondition } from "../src/types";

type Aspect="persists"|"worsens"|undefined;
const rash="271807003", itch="418363000", pain="22253000", fever="386661006", headache="25064002";
it.each([
  ["rash or if itching persists","any",[rash,itch],[undefined,"persists"]],
  ["rash or itching persists","any",[rash,itch],[undefined,"persists"]],
  ["rash and if itching worsens","all",[rash,itch],[undefined,"worsens"]],
  ["rash and if pain and itching persist","all",[rash,pain,itch],[undefined,"persists","persists"]],
  ["fever or if headache or if itching persists","any",[fever,headache,itch],[undefined,undefined,"persists"]]
] as const)("binds the closing predicate within its own conditional in %s",(guard,operator,codes,aspects)=>{
 const p=parseSig("Take 1 tablet daily. Do not take if "+guard+".");
 for(const view of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]){
  const med=importCanonicalCourse(structuredClone(view)).stages.flatMap(s=>s.administrations).find(m=>m.predicate);
  expect(med?.predicate?.kind).toBe("not");if(med?.predicate?.kind!=="not")throw Error("Missing withholding");
  function leaves(c:MedicationCondition):{code:string|undefined;aspect:Aspect}[]{
   if(c.kind==="state"){expect(c.expected).toBe(true);return [{code:c.finding?.code,aspect:c.wording?.aspect}];}
   expect(c.kind).toBe(operator);if(c.kind!=="all"&&c.kind!=="any")throw Error("Non-equivalent Boolean operator");
   return c.conditions.flatMap(leaves);
  }
  const states=leaves(med.predicate.condition);
  expect(states.map(x=>x.code)).toEqual(codes);
  // Without a second IF, singular "rash or itching persists" permits either
  // attachment to rash; itching is persistent on both readings.
  if(guard==="rash or itching persists"){expect([undefined,"persists"]).toContain(states[0].aspect);expect(states[1].aspect).toBe("persists");}
  else expect(states.map(x=>x.aspect)).toEqual(aspects);
  const selected=med.syntax?.instructionGraph?.relations?.find(r=>r.condition)?.condition;
  if(!selected)throw Error("Missing selected warning graph");
  function graph(c:NonNullable<typeof selected>):{code:string|undefined;aspect:Aspect}[]{
   if(!("operator" in c))return [{code:c.coding?.code,aspect:c.aspect}];
   expect(c.operator).toBe(operator);return c.operands.flatMap(graph);
  }
  expect(graph(selected)).toEqual(states);
 }
});

it("withholds for dizziness alone when only the fever needs to persist", () => {
  const p = parseSig("Take 1 tablet daily. Do not take if dizzy or if fever persists.");
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    for (const dizzy of [true, false]) {
      const from = "2027-01-01T00:00:00Z";
      const opts = { orderedAt: from, from, timeZone: "UTC", limit: 1, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day, evaluateCondition: (condition: MedicationCondition) =>
          evaluateMedicationCondition(condition, Object.fromEntries((function collect(c:MedicationCondition):[string,boolean][] {
            if(c.kind==="state")return [[c.name,c.finding?.code==="404640003" && !c.wording?.aspect && dizzy]];
            if(c.kind==="not")return collect(c.condition);
            return c.kind==="all"||c.kind==="any"?c.conditions.flatMap(collect):[];
          })(condition))) };
      expect(nextDueDoses(view, opts)).toHaveLength(dizzy ? 0 : 1);
      expect(calculateTotalUnits({ ...opts, dosage: view }).totalUnits).toBe(dizzy ? 0 : 1);
    }
  }
});
