import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, parseSigAsync } from "../src";

const examples = [
  ["en", "If pulse < 60, take 2 tablets every evening for 3 days", "If SBP < 90, take 1 tablet every morning for 7 days",
    "or", "until", "pulse"],
  ["th", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วัน",
    "หรือ", "จนกว่า", "ชีพจร"]
] as const;

for (const [locale, first, last, alternative, until, pulse] of examples) {
  it.each(["; ", ", ", " "])(`retains the open ${locale} alternative and both recipients with %j`, async separator => {
    const source = first + separator + last + (locale === "en" ? " " + alternative + " " + until : alternative + until);
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBe(alternative + " " + until);
    expect(await parseSigAsync(source, { locale })).toEqual(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const doses = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(2);
      for (const [index, name, value, amount, anchor, days] of [
        [0, pulse, 60, 2, "EVE", 3], [1, "sbp", 90, 1, "MORN", 7]
      ] as const) {
        const dose = doses[index];
        expect(dose).toMatchObject({
          predicate: { kind: "measurement", name, operation: "lt", value },
          amounts: [{ quantity: { value: amount, unit: "tab" } }],
          schedule: { recurrence: { anchors: [anchor], courseLength: { value: days } } }
        });
        expect(dose.choice).toBeUndefined();
        expect(dose.phaseEnd).toBeUndefined();
      }
    }
  });
}

it("keeps the overt result as the second course's unresolved alternative end", () => {
  const [, first, last] = examples[0];
  const value = parseSig(first + "; " + last + " or until symptoms improve", { locale: "en" });
  expect(value.meta.leftoverText).toBeFalsy();
  const doses = value.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(doses).toHaveLength(2);
  expect(doses[0].phaseEnd).toBeUndefined();
  expect(doses[1].phaseEnd).toMatchObject({ anchor: "unresolved", description: "or until symptoms improve" });
});
