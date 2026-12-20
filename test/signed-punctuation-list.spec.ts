import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Do not crush, chew, open, or dissolve.", ["crush", "chew", "open", "dissolve"]],
  ["Do not crush, chew, open or dissolve.", ["crush", "chew", "open", "dissolve"]],
  ["Do not crush, chew, and dissolve.", ["crush", "chew", "dissolve"]],
  ["Do not crush, chew or dissolve.", ["crush", "chew", "dissolve"]],
  ["Do not crush, open, cut, or split.", ["crush", "open", "cut", "split"]]
] as const)("keeps each coded prohibition in %s", (warning, expected) => {
  for (const source of [warning, "Take 1 tablet daily. " + warning]) {
    const p = parseSig(source);
    expect(p.meta.leftoverText?.trim() ?? "").toBe("");
    for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
      JSON.parse(JSON.stringify(p.fhirNext))]) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.filter(action => action.polarity === "negate").map(action => action.predicate.lemma)).toEqual(expected);
      expect(actions.some(action => expected.some(head => head === action.predicate.lemma) && !action.polarity)).toBe(false);
      expect(rows.flatMap(row => row.amounts?.flatMap(amount => amount.quantity ? [amount.quantity.value] : []) ?? []))
        .toEqual(source === warning ? [] : [1]);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/do not crush/iu);
    }
  }
});

it.each([
  ["Do not crush, chew, cut, or break.", ["crush", "chew", "cut"], ", or break"],
  ["Do not crush, open, cut, or snap.", ["crush", "open", "cut"], ", or snap"],
  ["Do not crush, chew or break.", ["crush", "chew"], "or break"],
  ["Do not crush or chew, or break.", ["crush", "chew"], ", or break"],
  ["ห้ามบด, เคี้ยว หรือ break", ["crush", "chew"], "หรือ break"]
] as const)("preserves an uncoded terminal without losing coded prohibitions in %s", (warning, expected, opaqueText) => {
  for (const source of [warning, "Take 1 tablet daily. " + warning]) {
    const p = parseSig(source);
    expect(p.meta.leftoverText?.trim() ?? "").toBe("");
    for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
      JSON.parse(JSON.stringify(p.fhirNext))]) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => [action.predicate.lemma, action.polarity])).toEqual(
        expected.map(lemma => [lemma, "negate"]));
      expect(rows.flatMap(row => row.additionalInstructions ?? []).some(row => row.text === opaqueText && !row.coding))
        .toBe(true);
      expect(rows.flatMap(row => row.amounts?.flatMap(amount => amount.quantity ? [amount.quantity.value] : []) ?? []))
        .toEqual(source === warning ? [] : [1]);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("do not " + opaqueText.slice(opaqueText.lastIndexOf(" ") + 1));
    }
  }
});
