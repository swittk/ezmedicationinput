import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

const source = "swallow whole; do not split crush chew or dissolve";
const warning = "Do not split, crush, chew, or dissolve.";

describe("current primary and retained opaque advice coverage", () => {
  it("keeps all four prohibitions and no extra doses on fresh labels", () => {
    const parsed = parseSig(source);
    expect(parsed.longText).toBe("Swallow whole. " + warning);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate).toBeUndefined();
      expect(row.timing).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swallow whole. " + warning);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toBe("กลืนทั้งเม็ด. ห้ามแบ่ง, บด, เคี้ยวหรือละลาย.");
      expect(thai).not.toMatch(/[A-Za-z]/u);
      expect(thai).not.toContain("ข้อความเดิม");
    }
  });

  it("keeps an independent custom instruction beside every prohibition", () => {
    const text = "Swallow according to the clinic card";
    const parsed = parseSig(source, { i18n: { formatLong: () => text } });
    expect(parsed.longText).toBe(text);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered).toContain(text);
      expect(rendered.split(warning)).toHaveLength(2);
    }
  });
});
