import { expect, it } from "vitest";
import { formatSig, fromFhir, type FhirR6DosageInstruction } from "../src/index";

it("keeps a selected header beside a distinct component translation even if the member base repeats the header", () => {
  const base = "Apply a thin layer";
  const header = "Apply a light coating";
  const site = "Apply on the left cheek";
  const translation = (text: string) => ({
    extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "en" }, { url: "content", valueString: text }
    ] }]
  });
  for (const [text, selected] of [[header, undefined], [header, site], [header, header], [base, undefined]] as const) {
    const wire: FhirR6DosageInstruction = {
      renderedInstruction: base, _renderedInstruction: translation(header),
      step: [{ component: [{
        text, ...(selected === undefined ? {} : { _text: translation(selected) }),
        timing: { repeat: { timeOfDay: ["08:00:00"] } }
      }] }]
    };
    const before = structuredClone(wire);
    const options = { locale: "en", realizationMode: "normalized" } as const;
    for (const style of ["long", "short"] as const) {
      const label = formatSig(wire, style, options);
      expect(label.split(header)).toHaveLength(2);
      expect(label.split(site)).toHaveLength(selected === site ? 2 : 1);
      expect(label).not.toContain(base);
      expect(label).toContain(style === "long" ? "8:00 am" : "08:00");
      expect(wire).toStrictEqual(before);
    }
  }
});

function checkHeaderAndComponent(text: string, selected: string, translatedHeader: boolean): void {
  const header = "Apply a light coating";
  const site = "Apply on the left cheek";
  const en = (label: string) => ({
    extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "en" }, { url: "content", valueString: label }
    ] }]
  });
  const wire: FhirR6DosageInstruction = {
    renderedInstruction: header, ...(translatedHeader ? { _renderedInstruction: en(header) } : {}),
    step: [{ component: [{
      text, _text: en(selected), timing: { repeat: { timeOfDay: ["08:00:00"] } }
    }] }]
  };
  const options = { locale: "en", realizationMode: "normalized" } as const;
  const before = structuredClone({ wire, options });
  const long = formatSig(wire, "long", options);
  const short = formatSig(wire, "short", options);
  expect({ wire, options }).toStrictEqual(before);
  const fresh = structuredClone(wire);
  const imported = fromFhir(fresh, { ...options });
  expect(fresh).toStrictEqual(before.wire);
  for (const [label, clock] of [
    [long, "8:00 am"], [short, "08:00"],
    [imported.longText, "8:00 am"], [imported.shortText, "08:00"]
  ]) {
    expect(label.split(header)).toHaveLength(2);
    expect(label.split(site)).toHaveLength(selected === site ? 2 : 1);
    expect(label.split(clock)).toHaveLength(2);
    expect(label).not.toContain("Apply a thin layer");
  }
}

it("keeps a translated header that matches the base beside a distinct selected site", () => {
  checkHeaderAndComponent("Apply a light coating", "Apply on the left cheek", true);
});

it("displays a plain header matching the selected component once in direct and imported previews", () => {
  checkHeaderAndComponent("Apply a thin layer", "Apply a light coating", false);
});
