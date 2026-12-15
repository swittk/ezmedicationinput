import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, parseSigAsync,
  registerInstructionActionLocaleAdapter
} from "../src";

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days or until symptoms improve"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วันหรือจนกว่าจะดีขึ้น"]
] as const)("keeps a registered stopping result on its original guarded Course in %s", async (locale, source) => {
  const original = getInstructionActionLocaleAdapter(locale);
  try {
    registerInstructionActionLocaleAdapter({ ...original, parseConditionResolution() { return undefined; } });
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(await parseSigAsync(source, { locale })).toEqual(parsed);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const doses = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(1);
      expect(doses[0]).toMatchObject({
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        predicate: { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
        schedule: { recurrence: { anchors: ["MORN"], courseLength: { value: 7 } } },
        phaseEnd: { anchor: "unresolved" }
      });
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days or until symptoms improve. " +
    "If temperature > 38, take 3 tablets every morning for 5 days", "temperature"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วันหรือจนกว่าจะดีขึ้น; " +
    "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ดทุกเช้า 5 วัน", "ไข้"]
] as const)("keeps a later measured scope independent of the first course result in %s", async (locale, source, secondName) => {
  const original = getInstructionActionLocaleAdapter(locale);
  try {
    registerInstructionActionLocaleAdapter({ ...original, parseConditionResolution() { return undefined; } });
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(await parseSigAsync(source, { locale })).toEqual(parsed);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const doses = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(2);
      expect(doses).toMatchObject([
        { amounts: [{ quantity: { value: 1 } }],
          predicate: { name: "sbp", operation: "lt", value: 90 },
          schedule: { recurrence: { anchors: ["MORN"], courseLength: { value: 7 } } },
          phaseEnd: { anchor: "unresolved" } },
        { amounts: [{ quantity: { value: 3 } }],
          predicate: { name: secondName, operation: "gt", value: 38 },
          schedule: { recurrence: { anchors: ["MORN"], courseLength: { value: 5 } } } }
      ]);
      expect(doses[1].phaseEnd).toBeUndefined();
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
