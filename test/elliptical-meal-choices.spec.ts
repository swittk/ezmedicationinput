import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  "กิน 1 เม็ด หลังอาหารเช้าหรือกลางวันหรือเย็น 7 วัน",
  "กิน 1 เม็ด หลังอาหารเช้าหรืออาหารกลางวันหรืออาหารเย็น 7 วัน"
])("keeps one choice and the entire course for %s", source => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhirNext.renderedInstruction).toBe(source);
  for (const view of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["PCM"], ["PCD"], ["PCV"]]);
    expect(members.every(m => m.choice && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    for (const m of members) {
      const length = m.schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(7);
      expect(length?.code ?? length?.unit).toBe("d");
    }
  }
});

it("keeps a conjunction under one after-meal schedule", () => {
  const p = parseSig("กิน 1 เม็ด หลังอาหารเช้าและเย็น", { locale: "th" });
  expect(p.fhir).toHaveLength(1);
  expect(p.fhir[0].timing?.repeat?.when).toEqual(["PCM", "PCV"]);
  expect(p.meta.canonical.course!.stages[0].administrations[0].choice).toBeUndefined();
});
