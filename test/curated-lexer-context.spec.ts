import { describe, expect, it } from "vitest";
import {
  getMedicationLexerLocalePack, importCanonicalCourse, listMedicationSurfaceSegmenters,
  parseSig, registerMedicationLexerLocalePack, registerMedicationSurfaceSegmenter
} from "../src";

describe("curated lexer context", () => {
  it("retains a declared dose unit and event through a forwarding Thai lexer", () => {
    const pack = getMedicationLexerLocalePack("th")!;
    const thai = listMedicationSurfaceSegmenters().find(p => p.locale === "th")!;
    registerMedicationSurfaceSegmenter({ ...thai, segment: input => input === "ชิ้นเช้า"
      ? [{ segment: "ชิ้น", index: 0 }, { segment: "เช้า", index: "ชิ้น".length }]
      : thai.segment(input) });
    registerMedicationLexerLocalePack({ ...pack, apply: (...args) => pack.apply(...args) });
    try {
      const parsed = parseSig("กิน 3ชิ้นเช้า", { locale: "th", unitMap: { "ชิ้น": "tab" } });
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
        expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      }
    } finally {
      registerMedicationLexerLocalePack(pack);
      registerMedicationSurfaceSegmenter(thai);
    }
  });

  it("selects a registered hour suffix in a clock list without changing the dose", () => {
    const pack = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({
      ...pack, clockSuffixSequences: [...(pack.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source, _options, clockSuffixProbe) {
        const words = pack.apply(tokens, source);
        // The suffix belongs to a clock operand, not an unqualified count of hours.
        const clockList = clockSuffixProbe || words.some(word => word.original === "/");
        return words.map((word, i) => clockList && word.lower === "hours-local" &&
          words[i - 1]?.kind === "NUMBER" ? { ...word, clockSuffixLength: 1 } : word);
      }
    });
    try {
      const parsed = parseSig("Take 1 capsule at 07:00/15 hours-local/21:00", { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity?.value).toBe(1);
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["07:00:00", "15:00:00", "21:00:00"]);
      }
    } finally { registerMedicationLexerLocalePack(pack); }
  });
});
