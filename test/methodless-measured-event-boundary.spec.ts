import { expect, it } from "vitest";
import { courseEventMembers } from "./helpers/course-event-members";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const onset = "1 tab po bid for 5 days starting on the first day of menstruation";
const ending = "1 tab po daily until menstruation starts, then stop";
const noon = "Take 2 tablets at noon";
const q = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 12 };
const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function wires(text: string, options?: ParseOptions) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(fresh(p.fhirNext))].map(fresh);
}
it.each([true, false])("keeps an independent noon prescription outside its neighbor’s event (onset: %s)", start => {
  for (const before of [true, false]) {
    const bounded = start ? onset : ending;
    for (const w of wires(before ? noon + ". " + bounded : bounded + ". " + noon)) {
      const stages = importCanonicalCourse(w).stages;
      const rows = courseEventMembers(stages);
      expect(rows.map(({ a }) => a.amounts?.[0]?.quantity?.value)).toEqual(before ? [2, 1] : [1, 2]);
      const b = rows[before ? 1 : 0], n = rows[before ? 0 : 1];
      expect(start ? b.a.phaseStart ?? b.stage.start : b.a.phaseEnd ?? b.stage.end).toMatchObject(start ?
        { anchor: "coded-event", contextCode: { coding: [{ code: "769564007" }] } } :
        { anchor: "unresolved", description: "until menstruation starts" });
      expect(n.a.phaseStart ?? n.stage.start).toBeUndefined();
      expect(n.a.phaseEnd ?? n.stage.end).toBeUndefined();
      expect(() => nextDueDoses(w, q)).toThrow(/requires a treatment-start offset/);
      expect(() => calculateTotalUnits({dosage:w,...q,durationValue:5,durationUnit:FhirPeriodUnit.Day})).toThrow(/requires a treatment-start offset/);
    }
  }
});
it.each([
  ["starting at a dialysis session", "108241001", true], ["until dialysis", "108241001", false],
  ["starting at procedure alpha", "alpha", true]
] as const)("keeps the registered clinical event %s unresolved rather than borrowing the order date", (words, code, start) => {
  const opt: ParseOptions = { instructionConceptMap: { "procedure alpha": { role: AdviceArgumentRole.Activity,
    code: "alpha", display: "procedure alpha", coding: { system: "urn:clinic", code: "alpha" } } } };
  for (const w of wires("1 tablet daily " + words, opt)) {
    const [stage] = importCanonicalCourse(w).stages, [a] = stage.administrations;
    expect(a.amounts?.[0]?.quantity?.value).toBe(1);
    expect(start ? a.phaseStart ?? stage.start : a.phaseEnd ?? stage.end).toMatchObject({anchor:"coded-event",contextCode:{coding:[{code}]}});
    expect(() => nextDueDoses(w,q)).toThrow(/requires a treatment-start offset/);
  }
});
it("does not turn a real disjunction, signed directive, or review-only activity into a mandatory dose", () => {
  for (const w of wires(onset + " or take 2 tablets at noon")) {
    const [one,two] = courseEventMembers(importCanonicalCourse(w).stages).map(x=>x.a);
    expect([one.amounts?.[0]?.quantity?.value,two.amounts?.[0]?.quantity?.value]).toEqual([1,2]);
    expect(one.choice?.groupId).toBeTruthy();
    expect(two.choice?.groupId).toBe(one.choice!.groupId);
    expect(two.choice?.branchId).not.toBe(one.choice!.branchId);
    expect(() => calculateTotalUnits({dosage:w,...q,durationValue:5,durationUnit:FhirPeriodUnit.Day})).toThrow();
  }
  for (const source of ["Do not take 1 tablet daily until dialysis","Rinse once daily until dialysis"])
    for (const w of wires(source))
      expect(courseEventMembers(importCanonicalCourse(w).stages).some(({a})=>a.amounts?.some(x=>x.quantity?.value))).toBe(false);
});
it("keeps the calendar facts of a true day one or a true known January onset executable", () => {
  for (const [source,total] of [["1 tablet daily starting on the first day",5],
    ["1 tablet twice daily for 5 days starting on January 7, 2027",4]] as const)
    for (const w of wires(source))
      expect(calculateTotalUnits({dosage:w,...q,durationValue:5,durationUnit:FhirPeriodUnit.Day}).totalUnits).toBe(total);
});
