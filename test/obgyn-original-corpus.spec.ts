import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { corpus } from "./obgyn-original-corpus.fixture";

describe("complete original clinical instruction corpus", () => {
  it.each(corpus)("retains the complete original %s across native and fresh wire views", (_name, source) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const inputs = [
      parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)
    ];
    const expected = {
      en: formatSig(inputs[0], "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(inputs[0], "long", { locale: "th", realizationMode: "normalized" })
    };
    expect(expected.en.length).toBeGreaterThan(0);
    expect(expected.th).toMatch(/[ก-๙]/u);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected[locale]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
