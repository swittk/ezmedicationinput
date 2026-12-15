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
