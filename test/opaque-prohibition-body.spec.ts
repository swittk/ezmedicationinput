import { describe, expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, parseSig } from "../src/index";

describe("overt and inherited prohibitions on an unresolved coordinate", () => {
  it.each([
    "do not eat, drink, or do not smoke",
    "do not eat or smoke",
    "do not eat or do not smoke after taking",
    "do not drink water or do not smoke if dizzy"
  ])("retains one opaque warning across the course and both wires: %s", warning => {
    const parsed = parseSig("Take 1 tablet daily; " + warning);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(s => s.administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []));
      expect(actions.some(a => a.predicate.lemma === "smoke" || a.sourceText.includes("smoke"))).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/smoke/igu)).toHaveLength(1);
      expect(en).toMatch(/do not smoke/i);
      expect(en).not.toMatch(/do not do not/i);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });
});
