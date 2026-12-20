import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

describe("independent event codes after an opaque numeric nominal", () => {
  it.each([["HS", "HS"], ["AC", "AC"], ["PC", "PC"], ["ACM", "ACM"]])(
    "retains the independently authored %s event", (surface, event) => {
    const source = "Take 1 tablet store in refrigerator 2-8 C " + surface + " for 7 days";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when).toEqual([event]);
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Store in refrigerator 2-8 C");
    }
  });

  it("retains a temperature suffix and a caller-selected non-Time nominal", () => {
    for (const parsed of [
      parseSig("Take 1 tablet store in refrigerator 2-8 C for 7 days"),
      parseSig("Take 1 tablet store in refrigerator 2-8 C HS for 7 days", {
        instructionConceptMap: { hs: { code: "room-label", display: "HS", role: AdviceArgumentRole.Material } },
      }),
    ]) {
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
        expect(row.timing?.repeat?.when).toBeUndefined();
        expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      }
    }
  });
  it.each([
    ["clinic chime", AdviceArgumentRole.Time, EventTiming.Evening],
    ["clinic badge", AdviceArgumentRole.Material, undefined],
  ] as const)("takes scope from the registered noun in %s, not from its spelling", (word, role, eventTiming) => {
    const note = "stamp label 5-9 K";
    const p = parseSig("Take 1 tablet " + note + " at " + word + " for 3 days. Take 2 capsules at noon", {
      instructionConceptMap: { [word]: { code: "caller-noun", display: word, role, eventTiming } },
    });
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      const [first, next] = rows;
      expect(first.doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(first.timing?.repeat?.when).toEqual(eventTiming ? [eventTiming] : undefined);
      expect(first.timing?.repeat?.boundsDuration?.value).toBe(eventTiming ? 3 : undefined);
      expect(first.additionalInstruction?.[0].text).toBe(eventTiming ? note : note + " at " + word + " for 3 days");
      expect(next.doseAndRate?.[0].doseQuantity?.value).toBe(2);
      expect(next.timing?.repeat?.when).toEqual(["NOON"]);
      expect(next.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(next.additionalInstruction).toBeUndefined();
    }
  });

});
