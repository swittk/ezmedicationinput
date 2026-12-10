import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

describe("PRN sequence support verbs", () => {
  it.each([
    ["Take 1 tablet daily", "pain", "26643006", "22253000"],
    ["Apply 1 FTU to both hands twice daily", "zorbix", "6064005", "clinic-reason"]
  ])("inherits the lexical route only with the agreed Amount in %s", (stage, reason, route, code) => {
    const source = stage + " for 7 days then use as needed for " + reason + ".";
    const parsed = parseSig(source, {
      prnReasonMap: { zorbix: { text: "zorbix", coding: { code: "clinic-reason", system: "urn:clinic" } } }
    });
    for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value)), before = JSON.stringify(input);
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.instruction).toBe(source);
      expect(rows).toHaveLength(2);
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[1].method?.text).toBe("Use");
      expect(rows[1].route?.coding?.[0].code).toBe(route);
      expect(rows[1].asNeeded).toBe(true);
      expect(rows[1].asNeededFor?.[0].coding?.[0].code).toBe(code);
      expect(rows[1].doseAndRate?.[0].doseQuantity).toEqual(rows[0].doseAndRate?.[0].doseQuantity);
      expect(rows[1].timing?.repeat?.duration).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
        .toLowerCase().split(reason)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a free-standing indication out of the medication Object role", () => {
    const parsed = parseSig("Use as needed for pain.");
    expect(parsed.fhir[0].route).toBeUndefined();
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(parsed.fhir[0].asNeededFor?.[0]?.text).toBe("pain");
    expect(formatSig(parsed.fhirNext, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Use the medication as needed for pain.");
  });
});
