import { expect, it } from "vitest";
import { getAdviceLocaleAdapter, parseSig, registerAdviceLocaleAdapter, toFhirR5Dosages } from "../src/index";

it.each(["Rinse with water after use.", "Use after meals. Rinse with clean water after use."])(
  "retains material source evidence on the selected instruction: %s", source => {
    const parsed = parseSig(source);
    const instructions = parsed.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? []);
    const evidence = instructions.flatMap(instruction => instruction.evidence ?? []);
    const authored = source.includes("clean") ? "Rinse with clean water" : "Rinse with water";
    const start = source.indexOf(authored);
    expect(evidence).toContainEqual(expect.objectContaining({ lexicalCategory: "instruction",
      spans: [{ start, end: start + authored.length, text: authored }] }));
  }
);

it.each([false, true])("keeps only independent material advice when a provider customizes it: %s", custom => {
  const stock = getAdviceLocaleAdapter("en");
  registerAdviceLocaleAdapter({ ...stock, finalize(text) {
    const wording = stock.finalize(text);
    return custom ? wording.replace(/^Rinse\b/i, "Clean") : wording;
  } });
  try {
    const parsed = parseSig("Rinse with water and spit out.", { locale: "en" });
    const expected = custom ? ["Rinse with water", "Clean with water"] : ["Rinse with water"];
    for (const dosage of [JSON.parse(JSON.stringify(parsed.fhir))[0],
      toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhirNext)))[0]]) {
      expect(dosage.additionalInstruction?.map((row: { text?: string }) => row.text)).toEqual(expected);
    }
    const rows = parsed.meta.canonical.clauses[0].additionalInstructions;
    expect(rows?.flatMap(row => row.evidence ?? []).flatMap(evidence => evidence.spans).map(span => span.text))
      .toEqual([custom ? "with water" : "Rinse with water"]);
    expect(parsed.longText).toContain("spit out");
  } finally { registerAdviceLocaleAdapter(stock); }
});
