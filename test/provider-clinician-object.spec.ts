import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { AdviceArgumentRole } from "../src/types";

describe("complete provider clinician Object wording", () => {
  it("preserves selected same-code nominal labels and its authored span in fresh views", () => {
    const source = "Consult your doctor.";
    const labels = { en: "your designated physician", th: "แพทย์ประจำตัวของคุณ" };
    const parsed = parseSig(source, {
      instructionConceptMap: {
        "your doctor": {
          code: "doctor",
          role: AdviceArgumentRole.Object,
          display: labels.en,
          i18n: labels,
          coding: { system: "http://snomed.info/sct", code: "158965000", display: "Medical practitioner" }
        }
      }
    });
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const action = course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
      expect(action?.predicate.lemma).toBe("consult");
      const object = action?.args.find(argument => argument.role === AdviceArgumentRole.Object);
      expect(object).toMatchObject({ conceptId: "doctor", text: "your doctor", i18n: labels,
        span: { start: 8, end: 19 } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Consult your designated physician.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ปรึกษาแพทย์ประจำตัวของคุณ.");
    }
  });
  it("still composes the determiner when the caller defines only the nominal head", () => {
    const parsed = parseSig("Consult your doctor.", {
      instructionConceptMap: {
        doctor: { code: "doctor", role: AdviceArgumentRole.Object, display: "doctor", i18n: { th: "แพทย์" } }
      }
    });
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Consult your doctor.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ปรึกษาแพทย์ของคุณ.");
    }
  });

});
