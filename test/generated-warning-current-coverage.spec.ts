import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

describe("generated warning current row coverage", () => {
  it.each([
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง หลีกเลี่ยงแอลกอฮอล์",
    "Take 1 tablet twice daily; avoid alcohol",
    "Take 1 tablet twice daily and avoid alcohol.",
    "กิน 1 เม็ดวันละ 2 ครั้ง และหลีกเลี่ยงแอลกอฮอล์.",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามดื่มแอลกอฮอล์"
  ])("retains one complete warning through native and fresh wire views: %s", source => {
    const parsed = parseSig(source);
    const native = parsed.meta.canonical.course;
    const expected = Object.fromEntries(["en", "th"].map(locale => [locale,
      formatSig(native, "long", { locale, realizationMode: "normalized" })]));
    expect(expected.en).toMatch(/avoid alcoholic drinks/i);
    expect(expected.en.match(/alcohol/gi)).toHaveLength(1);
    expect(expected.th.match(/แอลกอฮอล์/gu)).toHaveLength(1);
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected[locale]);
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.additionalInstruction?.flatMap(instruction => instruction.coding ?? []))
        .toContainEqual(expect.objectContaining({ code: "419822006" }));
    }
  });
});
