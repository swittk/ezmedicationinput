import { expect, it } from "vitest";
import { formatSig, hasUntranslatedText, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

function forms(source: string, options: ParseOptions = { locale: "en" }) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)].map(view => JSON.parse(JSON.stringify(view)));
}

function labels(input: ReturnType<typeof forms>[number]) {
  return ["en", "th"].map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
}

it("keeps the leading manner on the same mouth rinse as the material and activity", () => {
  for (const [source, locale] of [
    ["Rinse mouth thoroughly with water after use.", "en"],
    ["บ้วนปากให้ทั่วด้วยน้ำหลังใช้", "th"]
  ]) for (const input of forms(source, { locale })) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ args: [
      { role: "manner", conceptId: "thoroughly" },
      { role: "substance", conceptId: "water", relation: "with" },
      { role: "activity", conceptId: "use", relation: "after" }
    ] }]);
    expect(labels(input)).toEqual(["Rinse mouth thoroughly with water after use.", "บ้วนปากให้ทั่วด้วยน้ำหลังใช้."]);
  }
});

it("states a measured mouth rinse and the time of that rinse only once", () => {
  for (const input of forms("Rinse mouth thoroughly with 10 mL water after use.")) {
    const [en, th] = labels(input);
    expect(en).toBe("Rinse mouth thoroughly with 10 mL water after use.");
    expect(th).toMatch(/^บ้วนปากให้ทั่วด้วย\s*10 มิลลิลิตร\s*น้ำ\s*หลังใช้\.$/u);
  }
});

it("preserves a prohibition and does not supply a manner on an unqualified instruction", () => {
  for (const input of forms("Do not rinse mouth thoroughly with water after use."))
    expect(labels(input)).toEqual(["Do not rinse mouth thoroughly with water after use.", "ห้ามบ้วนปากให้ทั่วด้วยน้ำหลังใช้."]);
  for (const input of forms("Rinse mouth with water before use."))
    expect(labels(input)).toEqual(["Rinse mouth with water before use.", "บ้วนปากด้วยน้ำก่อนใช้."]);
});

it("respects a declared manner with the same surface as a stock modifier", () => {
  for (const input of forms("Rinse mouth well with water after use.", {
    instructionConceptMap: { well: { role: AdviceArgumentRole.Manner,
      code: "clinic-careful", display: "carefully", i18n: { th: "อย่างระมัดระวัง" } } }
  })) {
    const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args[0]).toMatchObject({ role: "manner", conceptId: "clinic-careful" });
    expect(labels(input)).toEqual(["Rinse mouth carefully with water after use.", "บ้วนปากอย่างระมัดระวังด้วยน้ำหลังใช้."]);
  }
});

it("retains the whole authored time when the projected heading covers only the manner", () => {
  for (const phrase of ["after use with water", "before use with water", "after use with 10 mL water"]) {
    const source = "Rinse thoroughly " + phrase + ".";
    for (const input of forms(source)) {
      expect(labels(input)).toEqual([source, "ล้างให้ทั่ว " + phrase + "."]);
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(hasUntranslatedText(input, "en")).toBe(false);
    }
  }
});
