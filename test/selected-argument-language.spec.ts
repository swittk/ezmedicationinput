import { expect, it } from "vitest";
import { formatSig, parseSig, registerMedicationLocaleDetector } from "../src/index";

const options = { locale: "en", realizationMode: "normalized" as const };
const warning = "ห้ามทาเข้าไปในช่องคลอด";
const source = "Apply a thin layer twice daily for 7 days. ทาบริเวณปากช่องคลอดและอวัยวะเพศภายนอกที่มีอาการคัน " +
  warning + " ล้างมือก่อนและหลังใช้ยา.";

it("uses the selected argument's own translation in mixed instructions in every representation", () => {
  const result = parseSig(source, { locale: "en" });
  for (const view of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    for (const input of [view, JSON.parse(JSON.stringify(view))]) {
      const saved = JSON.stringify(input);
      const text = formatSig(input, "long", options);
      expect(text.match(/do not apply into the vagina/gi)).toHaveLength(1);
      expect(text).not.toContain(warning);
      expect(text).toContain("before use and after use");
      expect(formatSig(input, "long", { ...options, locale: "th" }).split(warning)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(saved);
    }
  }
});

it("retains an independently authored translation and an undetermined warning", () => {
  const course = JSON.parse(JSON.stringify(parseSig("Apply twice a day. " + warning, options).meta.canonical.course));
  const row = course.stages[0].administrations[0].syntax.additionalInstructions.find(
    (entry: { text: string }) => entry.text === warning);
  row.i18n = { en: "For external use only" };
  const text = formatSig(course, "long", options);
  expect(text).toContain("For external use only");
  expect(text).not.toContain("Do not apply");
  const opaque = parseSig("Apply once daily. ห้ามใช้ในเด็ก", options).meta.canonical.course!;
  expect(formatSig(opaque, "long", options)).toContain("ห้ามใช้ในเด็ก");
});

it("keeps the occurrence language when an unrelated detector is registered", () => {
  const course = parseSig("Apply twice a day. " + warning, options).meta.canonical.course!;
  registerMedicationLocaleDetector({ locale: "zql", test: () => false });
  expect(formatSig(course, "long", { ...options, locale: "en-GB" })).toContain("Do not apply into the vagina");
});
