import { expect, it } from "vitest";
import { formatSig, type FhirR6DosageInstruction } from "../src/index";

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
