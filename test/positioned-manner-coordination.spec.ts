import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, type ParseOptions, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 2, durationUnit: "d" as const, limit: 4 };
function views(text: string, options?: ParseOptions) {
  const p = parseSig(text, { ...options, assumeSingleDiscreteDose: false });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
describe("separately measured conjuncts with their own Manner and position", () => {
  it.each([
    ["Swallow 1 tablet whole in the morning and 2 tablets whole in the evening.", "tab"],
    ["Swallow 2 capsules whole in the evening and 1 capsule whole in the morning", "cap"],
    ["กลืน 1 เม็ด ทั้งเม็ด ในตอนเช้า และ 2 เม็ด ทั้งเม็ด ในตอนเย็น", "tab"]
  ])("preserves both actual measures on their own visits without defaulting a dose: %s", (text, unit) => {
    for (const w of views(text)) {
      const visits = nextDueDosesDetailed(w, query);
      expect(visits.map(v => [v.time.slice(11,16), v.administration.amounts?.[0]?.quantity?.value,
        v.administration.amounts?.[0]?.quantity?.unit])).toEqual([
        ["08:00",1,unit],["19:00",2,unit],["08:00",1,unit],["19:00",2,unit]
      ]);
      expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(6);
    }
  });
  it("keeps a governing compound Object intact instead of releasing its morning as a clock", () => {
    const words = "the morning and 2 tablets whole";
    const options = { instructionConceptMap: {
      [words]: { code: "compound", display: words, role: AdviceArgumentRole.Object }
    } };
    for (const w of views("Swallow 1 tablet whole in the morning and 2 tablets whole in the evening", options)) {
      expect(importCanonicalCourse(w).stages.flatMap(s => s.administrations).some(a =>
        a.amounts?.[0]?.quantity?.value === 1 && a.schedule?.recurrence?.anchors?.some(t => t === "MORN"))).toBe(false);
    }
  });
  it("retains the two measured positions with an unrelated dictionary", () => {
    for (const w of views("Swallow 1 tablet whole in the morning and 2 tablets whole in the evening", {
      instructionConceptMap: { peanut: { code: "p", display: "peanut", role: AdviceArgumentRole.Object } }
    })) expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(6);
  });
  it("never releases a second mandatory evening dose from inside a fronted condition", () => {
    const text = "If dizzy, swallow 1 tablet whole in the morning and 2 tablets whole in the evening";
    for (const w of views(text)) {
      const doses = importCanonicalCourse(w).stages.flatMap(s => s.administrations);
      expect(doses.some(a => a.amounts?.[0]?.quantity?.value === 2 && !a.asNeeded)).toBe(false);
    }
  });
});
