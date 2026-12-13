import { expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["หยุดยาถ้ามีไข้", "stop if fever"],
  ["หยุดยาถ้ายังมีไข้", "stop if fever persists"],
  ["หยุดยาถ้าปวดตา", "stop if eye pain"],
  ["กิน 1 เม็ดทุกเช้า หยุดยาถ้าเวียนศีรษะหรือถ้ามีไข้", "stop if dizziness or fever"],
  ["กิน 1 เม็ดทุกวัน ห้ามกินถ้าเวียนศีรษะหรือถ้ายังมีไข้", "if dizziness or fever persists"]
])("recognizes the complete registered English condition for %s", (source, label) => {
  const p = parseSig(source, { locale: "th" });
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = structuredClone(view);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(label);
    expect(hasUntranslatedText(input, "en")).toBe(false);
    expect(hasUntranslatedText(input, "en-GB")).toBe(false);
    expect(input).toEqual(view);
  }
});

it("still flags an unregistered operand beside a translated sibling", () => {
  const p = parseSig("หยุดยาถ้าเวียนศีรษะหรือไข้สูงมาก", { locale: "th" });
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("ไข้สูงมาก");
    expect(hasUntranslatedText(view, "en")).toBe(true);
  }
});

it("does not infer English from a code when the selected label is independent", () => {
  const p = parseSig("หยุดยาถ้ามีไข้", { locale: "th" });
  const course = importCanonicalCourse(structuredClone(p.fhirNext));
  const leaf = course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition;
  if (!leaf || "operator" in leaf) throw new Error("Missing condition");
  leaf.normalized = "ไข้สูงมาก";
  expect(hasUntranslatedText(course, "en")).toBe(true);
});
