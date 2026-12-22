import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 40 };
const fresh = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function forms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const r6 = fresh(parsed.fhirNext);
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
}

describe("original standing medication and selected local cleansing counsel", () => {
  it.each([
    ["Take 1 tablet at 12:00; rinse with clean water before use", 2, "tab", "before", "12:00:00"],
    ["Take 1 tablet daily; rinse with clean water before use", 2, "tab", "before", "09:00:00"],
    ["Take 1 tablet after meals. Rinse with clean water before use.", 6, "tab", "before", undefined],
    ["Take 1 capsule at 20:00; rinse with clean water after use", 2, "cap", "after", "20:00:00"]
  ] as const)("keeps the standing medication and the Rinse's own activity in %s", (source, count, unit, direction, clock) => {
    for (const input of forms(source)) {
      const course = importCanonicalCourse(input);
      let dose = 0, rinse = 0;
      for (const stage of course.stages)
        for (const member of stage.administrations) {
          for (const amount of member.amounts ?? []) {
            expect(amount.quantity).toMatchObject({ value: 1, unit });
            dose++;
          }
          for (const action of member.syntax?.instructionGraph?.actions ?? []) {
            if (action.predicate.lemma !== "rinse") continue;
            rinse++;
            expect(action.args).toEqual(expect.arrayContaining([
              expect.objectContaining({ role: "substance", conceptId: "clean_water" }),
              expect.objectContaining({ role: "activity", conceptId: "use", relation: direction })
            ]));
            expect(action.args.some(arg => arg.role === "amount")).toBe(false);
          }
        }
      expect([dose, rinse]).toEqual([1, 1]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: count, unit });
      if (clock) expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(entry => entry.time.slice(11, 19))).toEqual([clock, clock]);
    }
  });

  it.each([
    ["รับประทาน 1 เม็ดหลังอาหาร; ล้างด้วยน้ำสะอาดก่อนใช้", "before", "ก่อนใช้"],
    ["รับประทาน 1 เม็ดหลังอาหาร. ล้างด้วยน้ำสะอาดก่อนใช้", "before", "ก่อนใช้"],
    ["รับประทาน 1 เม็ดหลังอาหาร; ล้างด้วยน้ำสะอาดหลังใช้", "after", "หลังใช้"],
  ] as const)("keeps localized lexical Substance and Activity on their own Rinse: %s", (source, relation, wording) => {
    for (const input of forms(source)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const amounts = members.flatMap(member => member.amounts ?? []);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(amounts).toHaveLength(1);
      expect(amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("rinse");
      expect(actions[0].args).toEqual([
        expect.objectContaining({ role: "substance", conceptId: "clean_water" }),
        expect.objectContaining({ role: "activity", relation, conceptId: "use" })
      ]);
      const normalized = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(normalized).toContain("ล้างด้วยน้ำสะอาด" + wording);
      expect(normalized.split(wording)).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(nextDueDosesDetailed(input, { ...query, limit: 3 }).map(entry => entry.time.slice(11, 19)))
        .toEqual(["08:30:00", "13:00:00", "19:00:00"]);
    }
  });

  it("retains the procedural material and activity without inventing an unspecified amount", () => {
    for (const input of forms("Use after meals; rinse with clean water after use")) {
      for (const stage of importCanonicalCourse(input).stages)
        for (const member of stage.administrations) expect(member.amounts ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/rinse with clean water after use/gi)?.length).toBe(1);
    }
  });
});
