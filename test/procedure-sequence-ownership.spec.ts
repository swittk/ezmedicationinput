import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "Use 1-2 mL in the morning and evening; shake bottle before use; pour into the palm; mix with water; rub to form foam; wash hands after use"],
  ["th", "เขย่าขวดก่อนใช้; เทลงฝ่ามือ; ผสมน้ำเล็กน้อย; ถูให้เกิดฟอง; ใช้ล้างเฉพาะอวัยวะเพศภายนอก; ล้างออกด้วยน้ำสะอาด; ห้ามสวนล้างช่องคลอด"]
] as const)("keeps the ordered steps, amounts and their owners in %s", (locale, source) => {
  const result = parseSig(source, { locale });
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(locale === "en"
      ? ["shake", "pour", "mix", "rub", "wash"] : ["shake", "pour", "mix", "rub", "wash", "rinse", "douche"]);
    for (let i = 0; i < 4; i++) {
      const relation = graph.relations!.find(r => r.fromActionIndex === i && r.toActionIndex === i + 1);
      expect(relation).toMatchObject({ kind: "then", implicit: true });
      expect(source.slice(relation!.span!.start, relation!.span!.end)).toBe(";");
    }
    if (locale === "en") {
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      expect(calculateTotalUnits({ dosage: input, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
    } else {
      expect(graph.actions[2].args).toMatchObject([{ role: "substance", text: "น้ำ" }, { role: "amount", text: "เล็กน้อย" }]);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      expect(graph.actions[6].polarity).toBe("negate");
    }
  }
});

it("retains the destination and both local Activities across sentence boundaries", () => {
  const text = "Shake bottle before use. Pour into the palm. Wash hands after use.";
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const data of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(data)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "wash"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    expect(graph.actions[1].args).toMatchObject([{ role: "destination", text: "the palm" }]);
    expect(graph.actions[2].args).toMatchObject([{ role: "site", text: "hands" }, { role: "activity", relation: "after" }]);
    expect(graph.relations).toMatchObject([
      { fromActionIndex: 0, toActionIndex: 1, kind: "then", implicit: true },
      { fromActionIndex: 1, toActionIndex: 2, kind: "then", implicit: true }
    ]);
  }
});
