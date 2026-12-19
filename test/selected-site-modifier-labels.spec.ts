import { expect, it } from "vitest";
import { parseClauseSign, parseInstructionActions } from "../src/parser";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, projectCanonicalCourse,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

it("interprets a clinical modifier without composing display variants on the chart", () => {
  const source = "Apply 1 g to itchy skin", stock = getInstructionActionLocaleAdapter("th");
  let calls = 0;
  try {
    registerInstructionActionLocaleAdapter({ ...stock, composeAttributiveSite(head, qualifiers) {
      calls++;
      return head + " [" + qualifiers.join(", ") + "]";
    } });
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const parsed = parseSig(source), site = parsed.meta.canonical.clauses[0].site;
    expect(site).toMatchObject({ text: "itchy skin", i18n: { th: "ผิวหนัง [คัน]" } });
    expect(site?.coding).toBeUndefined();
    for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const saved = JSON.parse(JSON.stringify(value)), row = projectCanonicalCourse(importCanonicalCourse(saved)).fhir[0];
      expect(row.site?.coding?.length ?? 0).toBe(0);
      expect(JSON.stringify(row.site)).toContain("ผิวหนัง [คัน]");
      expect(JSON.stringify(saved)).not.toContain('"nominalWording"');
    }
  } finally { registerInstructionActionLocaleAdapter(stock); }
});

it("keeps registered focus wording with the same authored site after coding selection", () => {
  const source = "Apply 1 g to left eye only", stock = getInstructionActionLocaleAdapter("th");
  let calls = 0;
  try {
    registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers(head, modifiers) {
      calls++;
      return head + " [" + modifiers.join(", ") + "]";
    } });
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const action = parseInstructionActions(source)[0];
    expect(action.args.find(arg => arg.role === "site")?.i18n?.th).toBe("ตาซ้าย [only]");
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].site).toMatchObject({ coding: { code: "1290031003" }, i18n: { th: "ตาซ้าย [only]" } });
    for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const saved = JSON.parse(JSON.stringify(value)), row = projectCanonicalCourse(importCanonicalCourse(saved)).fhir[0];
      expect(row.site?.coding?.[0].code).toBe("1290031003");
      expect(row.site?.text).toBe("left eye only");
    }
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
