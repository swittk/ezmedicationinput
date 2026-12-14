import { expect, it } from "vitest";
import {
  formatSig, getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter
} from "../src";

it("keeps selected Activity translations separate from the complete action under registered wording", () => {
  const saved = ["en", "th"].map(locale => getInstructionActionLocaleAdapter(locale));
  const source = "Wash the hand before use and clean the face after use";
  const stock = parseSig(source, { locale: "en" });
  const rows = stock.fhir[0].additionalInstruction!;
  expect(rows.map(row => row.text)).toEqual(["before use", "after use"]);
  expect(rows[0]._text).toMatchObject({
    extension: [{ extension: [{ valueCode: "th" }, { valueString: "ก่อนใช้" }] }]
  });
  expect(rows[1]._text).toMatchObject({
    extension: [{ extension: [{ valueCode: "th" }, { valueString: "หลังใช้" }] }]
  });
  try {
    for (const enabled of [["en"], ["th"], ["en", "th"]]) {
      for (const original of saved) {
        registerInstructionActionLocaleAdapter(enabled.indexOf(original.locale) >= 0 ? {
          ...original, render(key, input) { return original.render(key, input); }
        } : original);
      }
      const registered = parseSig(source, { locale: "en" });
      expect(registered.fhir).toEqual(stock.fhir);
      expect(registered.fhirNext).toEqual(stock.fhirNext);
    }
  } finally {
    for (const original of saved) registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps the provider's wording on the full action while its timing row stays local", () => {
  const original = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      selectLexicalRealization(input) {
        if (input.frame.predicate.lemma === "clean" && input.site)
          return { ...input, label: "เช็ดทำความสะอาด" };
        return original.selectLexicalRealization?.(input) ?? input;
      }
    });
    const parsed = parseSig("Clean the face after use", { locale: "en" });
    expect(parsed.fhir[0].additionalInstruction![0]._text).toMatchObject({
      extension: [{ extension: [{ valueCode: "th" }, { valueString: "หลังใช้" }] }]
    });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      expect(formatSig(JSON.parse(JSON.stringify(input)), "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เช็ดทำความสะอาดใบหน้าหลังใช้");
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps each temporal Activity when the registered action renderer delegates the full frame", () => {
  const source = "Shake the bottle after use and mix the solution before use";
  const stock = parseSig(source, { locale: "en" });
  const saved = ["en", "th"].map(locale => getInstructionActionLocaleAdapter(locale));
  const observed: string[] = [];
  try {
    for (const original of saved) registerInstructionActionLocaleAdapter({
      ...original,
      render(key, input) {
        if (input.selectedActivity?.relation) observed.push(input.selectedActivity.relation);
        return original.render(key, input);
      }
    });
    const result = parseSig(source, { locale: "en" });
    expect(observed).toContain("before");
    expect(result.items[0].longText).toContain("after use and mix the solution before use");
    expect(result.fhir).toEqual(stock.fhir);
    expect(result.fhirNext).toEqual(stock.fhirNext);
  } finally {
    for (const original of saved) registerInstructionActionLocaleAdapter(original);
  }
});
