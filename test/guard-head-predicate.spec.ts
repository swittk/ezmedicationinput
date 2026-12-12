import { expect, it } from "vitest";
import { medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from "../src/medication-condition";

it("requires the authored guard head while retaining source order and consequent licensing", () => {
  const source = "1 tab if BP is under 90, unless dizzy";
  expect(medicationGuardLeadLexeme(source)).toMatchObject({ start: 6, end: 9, marker: "if" });
  expect(medicationGuardLeadLexeme("if a treatment day, take one")).toMatchObject({ start: 0, marker: "if" });
  expect(medicationGuardLeadLexeme("หากเป็นวันทำงาน, ใช้ยา")).toMatchObject({ start: 0, marker: "if" });
  expect(medicationGuardLeadLexeme("if dizzy")).toBeUndefined();
  expect(medicationGuardLeadLexeme("if dizzy", true)).toMatchObject({ start: 0, marker: "if" });
});

it("admits a provider predicate whose spelling is independent of the stock head", () => {
  const stock = medicationConditionLexicalFeatures();
  const features = { ...stock, numericGuard: /provided(?=\s+\d)/u };
  expect(medicationGuardLeadLexeme("take provided 12", false, features)).toEqual({ start: 5, end: 13, marker: "if" });
  const replacedHead = { ...stock, bareLead: /only when/u };
  expect(medicationGuardLeadLexeme("if BP under 90", false, replacedHead)).toMatchObject({ start: 0, marker: "if" });
});
