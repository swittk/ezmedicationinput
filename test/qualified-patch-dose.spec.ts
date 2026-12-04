import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

describe("route-qualified patch amount ownership", () => {
  it.each(["Apply 1 transdermal patch every Monday", "Apply one transdermal patch every Monday"])(
    "keeps its quantity and explicit route as separate selected facts: %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "patch" });
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "45890007" }));
      expect(row.timing?.repeat).toMatchObject({ dayOfWeek: ["mon"], period: 1, periodUnit: "wk" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply 1 patch transdermally once weekly on Monday.");
    }
  });

  it("keeps a prohibited patch amount inside its warning", () => {
    const parsed = parseSig("Do not apply 1 transdermal patch");
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate).toBeUndefined();
      expect(row.route).toBeUndefined();
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/do not apply/i);
      expect(text).toMatch(/1 transdermal patch/i);
    }
  });
});
