import { expect, it } from "vitest";
import { conditionToR6 } from "../src/dosage-course";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { EventTiming, type FhirR6DosageInstruction } from "../src/types";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const preparation = "Dissolve 1 tablet in water and drink in the morning and at bedtime on Monday and Wednesday.";
const bedtime = "Hold the bedtime dose if pulse < 60.";
const thai = "ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน วันจันทร์และวันพุธ งดยามื้อก่อนนอนถ้าชีพจร < 60";

it.each([
  [preparation + " " + bedtime, "en", "th", "ชีพจร", "ก่อนนอน"],
  [preparation + " " + bedtime + " Call the clinic.", "en", "th", "ชีพจร", "โทรติดต่อคลินิก"],
  ["Take 1 tablet in the morning and at bedtime. " + bedtime, "en", "th", "ชีพจร", "ก่อนนอน"],
  [thai, "th", "en", "pulse", "bedtime"],
  [thai, "en", "en", "pulse", "bedtime"],
  [preparation + " " + bedtime, undefined, "th", "ชีพจร", "ก่อนนอน"]
] as const)("expresses one selected hold after importing %s (%s to %s)", (source, language, locale, observation, retained) => {
  const parsed = parseSig(source, language ? { locale: language } : undefined);
  const labels: string[] = [];
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(value));
    const snapshot = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages[0].administrations.filter(a => a.predicate?.kind === "not")).toHaveLength(1);
    for (const dosage of [input, course]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label).toContain(retained);
      expect(label).toContain(observation);
      expect(label.split("< 60")).toHaveLength(2);
      labels.push(label);
    }
    expect(JSON.stringify(input)).toBe(snapshot);
  }
  expect(new Set(labels).size).toBe(1);
});

it("keeps an independent translation with a follow-up on the same measured hold", () => {
  const source = "Take 1 tablet in the morning and at bedtime. " + bedtime;
  const dose = parseSig(source).meta.canonical.course!.stages[0].administrations[1];
  const translated = "งดการให้ยามื้อก่อนนอนถ้าชีพจร < 60 แล้วโทรหาแพทย์";
  const input: FhirR6DosageInstruction = { renderedInstruction: source, step: [{ component: [{
    text: source,
    timing: { repeat: { when: [EventTiming["Before Sleep"]] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    condition: [conditionToR6(dose.predicate!)],
    extension: [buildInstructionGraphExtension(dose.syntax!.instructionGraph!)!],
    additionalInstruction: [{ text: "Hold the bedtime dose if pulse < 60", _text: { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "th" }, { url: "content", valueString: translated }
      ]
    }] } }]
  }] }] };
  const saved = JSON.stringify(input);
  const course = importCanonicalCourse(input);
  expect(course.stages[0].administrations[0].predicate).toEqual(dose.predicate);
  for (const dosage of [input, course]) {
    const text = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(text.split(translated)).toHaveLength(2);
  }
  expect(JSON.stringify(input)).toBe(saved);
});
