import { expect, it } from "vitest";
import { getAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { medicationGuardLeadLexeme } from "../src/medication-condition";

it("preserves source order and classification of dependent and explicit guard leads", () => {
  const stock = getAdviceLocaleAdapter("en").medicationConditions!;
  for (const [source, text] of [
    ["if BP > 100 unless instructed", "if "],
    ["if a treatment day, hold the dose", "if "],
    ["ถ้าความดัน > 100", "ถ้า"]
  ]) {
    expect(medicationGuardLeadLexeme(source, false, stock)).toMatchObject({
      start: 0, end: text.length, marker: "if"
    });
  }
  expect(medicationGuardLeadLexeme("if pain", false, stock)).toBeUndefined();
  expect(medicationGuardLeadLexeme("if pain", true, stock)).toMatchObject({ marker: "if" });
  expect(medicationGuardLeadLexeme("unless instructed", false, stock)).toMatchObject({ marker: "unless" });
});

it("does not demand a stock antecedent from independently registered condition expressions", () => {
  const stock = getAdviceLocaleAdapter("en").medicationConditions!;
  for (const field of ["numericGuard", "contextDayGuard"] as const) {
    const custom = { ...stock, [field]: /provided\s+/iu };
    for (const licensed of [true, false]) {
      expect(medicationGuardLeadLexeme("take provided stable", licensed, custom))
        .toEqual({ start: 5, end: 14, marker: "if" });
    }
  }
  expect(medicationGuardLeadLexeme("if BP > 100", false, { ...stock, bareLead: /given /iu }))
    .toMatchObject({ start: 0, end: 3, marker: "if" });
});
