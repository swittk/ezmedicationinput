import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

it("retains the selected addressee of a communication after the indication", () => {
  const source = "Take 1 tablet at onset of migraine or call your doctor if symptoms persist";
  const parsed = parseSig(source), saved = structuredClone(parsed);
  const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
    fresh(parsed.fhirNext)]) {
    const before = structuredClone(input);
    const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions;
    const call = actions?.find(action => action.predicate.lemma === "call");
    expect(call?.args[0]).toMatchObject({ text: "your doctor", conceptId: "doctor",
      coding: { code: "158965000" }, i18n: { en: "your doctor", th: "แพทย์ของคุณ" } });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("แพทย์ของคุณ");
    expect(input).toStrictEqual(before);
  }
  expect(parsed).toStrictEqual(saved);
});
