import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, parseSigAsync } from "../src";

it.each([
  {
    locale: "en" as const,
    source: "If SBP < 90, take 1 tablet every morning for 7 days"
  },
  {
    locale: "th" as const,
    source: "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วัน"
  }
])("preserves the authored fixed course on the measured guard in $locale", async ({ locale, source }) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(await parseSigAsync(source, { locale })).toEqual(parsed);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      predicate: { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
      schedule: { recurrence: { anchors: ["MORN"], courseLength: { value: 7 } } }
    });
  }
});

it("keeps each measured guard and fixed course on its own independently linked dose", async () => {
  const source = "If SBP < 90, take 1 tablet every morning for 7 days. " +
    "If temperature > 38, take 3 tablets every morning for 5 days";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(await parseSigAsync(source, { locale: "en" })).toEqual(parsed);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const doses = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(doses).toHaveLength(2);
    expect(doses).toMatchObject([
      { amounts: [{ quantity: { value: 1 } }], predicate: { name: "sbp" },
        schedule: { recurrence: { courseLength: { value: 7 } } } },
      { amounts: [{ quantity: { value: 3 } }], predicate: { name: "temperature" },
        schedule: { recurrence: { courseLength: { value: 5 } } } }
    ]);
  }
});
