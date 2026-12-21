import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function courses(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(input => importCanonicalCourse(JSON.parse(JSON.stringify(input))));
}

it.each([
  ["Take 14 mg over 2 hours. Infuse 8 mg over 3 hours.", false],
  ["Infuse 8 mg over 3 hours. Take 14 mg over 2 hours.", true]
] as const)("keeps course length and infusion runtime on their own medications: %s", (source, reversed) => {
  for (const course of courses(source)) {
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    const ordinary = members[reversed ? 1 : 0], infused = members[reversed ? 0 : 1];
    expect(ordinary.method?.text).toBe("Take");
    expect(ordinary.amounts?.[0].quantity).toMatchObject({ value: 14, unit: "mg" });
    expect(ordinary.amounts?.[0].rateRatio).toBeUndefined();
    const period = ordinary.schedule?.recurrence?.courseLength;
    expect([period?.value, period?.code ?? period?.unit]).toEqual([2, "h"]);
    expect(ordinary.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    expect(infused.method?.text).toBe("Infuse");
    expect(infused.amounts?.[0].quantity).toMatchObject({ value: 8, unit: "mg" });
    expect(infused.schedule?.recurrence).toMatchObject({ occurrenceDuration: 3, occurrenceDurationUnit: "h" });
    expect(infused.schedule?.recurrence?.courseLength).toBeUndefined();
  }
});

it("keeps a real locative Object separate from the following medication's elapsed course", () => {
  for (const course of courses("Apply 1 g over the marked area. Take 8 mg over 3 hours.")) {
    const [application, oral] = course.stages[0].administrations;
    expect(application.target?.text).toBe("marked area");
    expect(application.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(application.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(oral.amounts?.[0].quantity).toMatchObject({ value: 8, unit: "mg" });
    expect(oral.schedule?.recurrence?.courseLength?.value).toBe(3);
    expect(oral.target).toBeUndefined();
  }
});

it("keeps a separate clinical withholding condition live after a measured elapsed course", () => {
  for (const course of courses("Take 14 mg over 2 hours; if dizzy, hold the dose.")) {
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 14, unit: "mg" });
    expect(member.schedule?.recurrence?.courseLength?.value).toBe(2);
    expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    expect(member.predicate?.kind).toBe("not");
  }
});

it("keeps the independent local courses across Thai and English administration heads", () => {
  for (const course of courses("กินยา 14 มก. เป็นเวลา 2 ชั่วโมง. Take 8 mg over 3 hours.")) {
    expect(course.stages[0].administrations.map(member => [
      member.method?.text, member.amounts?.[0].quantity?.value,
      member.schedule?.recurrence?.courseLength?.value, member.schedule?.recurrence?.occurrenceDuration
    ])).toEqual([["Take", 14, 2, undefined], ["Take", 8, 3, undefined]]);
  }
});
