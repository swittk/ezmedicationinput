import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, projectCanonicalCourse,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

it("retains the selected localized scope of a coded Site on fresh R5 and R6 without translating its bare code", () => {
  const stock = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({
      ...stock, bodySiteNominalModifiers: (head, modifiers) => head + " [" + modifiers.join(", ") + "]"
    });
    const parsed = parseSig("Apply 1 g to left eye only");
    const site = parsed.meta.canonical.clauses[0].site!;
    expect(site).toMatchObject({ i18n: { th: "ตาซ้าย [only]" }, coding: { code: "1290031003", i18n: { th: "ตาซ้าย" } } });
    for (const data of [toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(data));
      const projected = projectCanonicalCourse(importCanonicalCourse(fresh)).fhir[0].site!;
      expect(projected.text).toBe("left eye only");
      expect(projected.coding?.[0].code).toBe("1290031003");
      expect(JSON.stringify(projected._text)).toContain("ตาซ้าย [only]");
      expect(JSON.stringify(projected.coding)).not.toContain("[only]");
    }
    // The bare anatomical coding still suffices on its own.
    expect(parseSig("Apply 1 g to left eye").fhir.site?._text).toBeUndefined();
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
