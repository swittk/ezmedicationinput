import { instructionConditionDaughter } from "../src/hpsg/constructions";
import { medicationConditionLexicalFeatures } from "../src/medication-condition";
import { ParserState } from "../src/parser-state";
import { tokenize } from "../src/parser";
import { registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-action-locale-adapter";
import type { ParseOptions } from "../src/types";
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

it("recognizes only the nominated source onset under the provider lexical rules", () => {
  const stock = getAdviceLocaleAdapter("en").medicationConditions!;
  const features = [
    stock,
    getAdviceLocaleAdapter("th").medicationConditions!,
    { ...stock, numericGuard: /provided(?=\s+\d)/iu },
    { ...stock, contextDayGuard: /given a treatment day/iu },
    { ...stock, guardLead: /^only if\s+/imu },
    { ...stock, bareLead: /only when\s+/iu }
  ];
  const sources = [
    "if BP > 100 unless instructed", "next if BP > 100",
    "only if dizzy", "next\nonly if dizzy", "provided 12", "take provided 12",
    "given a treatment day", "next given a treatment day", "only when stable",
    "ถ้าความดัน > 100", "next ถ้าความดัน > 100", "if pain", ""
  ];
  for (const lexicon of features) for (const licensed of [true, false]) for (const source of sources) {
    const anywhere = medicationGuardLeadLexeme(source, licensed, lexicon);
    const expected = anywhere?.start === 0 ? anywhere : undefined;
    expect(medicationGuardLeadLexeme(source, licensed, lexicon, "prefix")).toEqual(expected);
    expect(medicationGuardLeadLexeme(source, licensed, lexicon, "prefix")).toEqual(expected);
  }
});

function selectedList(source: string, options: ParseOptions = { locale: "en" }) {
  const tokens = tokenize(source);
  const context = { tokens, state: new ParserState(source, tokens), limit: tokens.length,
    dateSpans: [], options, clinicalCache: {}, deps: {
      addDayOfWeekList: () => undefined, addWhen: () => undefined,
      isCompatibleRouteRefinement: () => true, markToken: () => undefined,
      normalizeSiteText: (text: string) => text, recordEvidence: () => undefined,
      refreshMethodSurface: () => undefined, setRoute: () => undefined
    } };
  const predicate = instructionConditionDaughter(context, 0, source.length,
    medicationConditionLexicalFeatures(options.locale)).predicate;
  if (!predicate || !("operator" in predicate)) throw new Error("Missing condition list");
  expect(predicate.operator).toBe("all");
  return predicate.operands;
}

it.each([
  ["nausea persists, dizziness and fever", "nausea persists", "persists"],
  ["nausea worsens, dizziness and fever", "nausea worsens", "worsens"],
  ["patient has nausea, dizziness and fever", "patient has nausea", undefined],
  ["nausea occurs, dizziness and fever", "nausea occurs", undefined],
  ["ยังมีคลื่นไส้, เวียนศีรษะ และไข้", "ยังมีคลื่นไส้", "persists"],
  ["คลื่นไส้มากขึ้น, เวียนศีรษะ และไข้", "คลื่นไส้มากขึ้น", "worsens"]
] as const)("retains the selected finding and aspect inside %s", (source, text, aspect) => {
  const operands = selectedList(source);
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text, coding: { code: "422587007" } });
  const first = operands[0];
  expect("operator" in first ? undefined : first.aspect).toBe(aspect);
  expect(operands[1]).toMatchObject({ coding: { code: "404640003" } });
  expect(operands[2]).toMatchObject({ coding: { code: "386661006" } });
});

it("retains a complete configured finding across an internal list separator", () => {
  const operands = selectedList("nausea, dizziness persists, pain and fever", { locale: "en",
    symptomMap: { "nausea, dizziness": { text: "combined finding", coding: { system: "urn:test", code: "combined" } } } });
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text: "nausea, dizziness persists", aspect: "persists",
    coding: { system: "urn:test", code: "combined" } });
  expect(operands[1]).toMatchObject({ text: "pain" });
  expect(operands[2]).toMatchObject({ text: "fever" });
});

it("uses the curated provider's morphology on each selected finding", () => {
  const locale = "qv-condition-morphology";
  const advice = getAdviceLocaleAdapter("en");
  const action = getInstructionActionLocaleAdapter("en");
  registerAdviceLocaleAdapter({ ...advice, locale, medicationConditions: {
    ...advice.medicationConditions!, stateLeads: [/^observed\s+/iu]
  } });
  registerInstructionActionLocaleAdapter({ ...action, locale, conditionAspects: {
    ...action.conditionAspects, persists: { prefix: /^still\s+/iu }
  } });
  const operands = selectedList("still observed nausea, dizziness and fever", { locale });
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text: "still observed nausea", aspect: "persists",
    coding: { code: "422587007" } });
});

it.each(["miss 2 doses, nausea and fever", "ลืมยา 2 ครั้ง , คลื่นไส้ และไข้"])(
  "retains the selected count and following conditions in %s", source => {
    const operands = selectedList(source);
    expect(operands).toHaveLength(3);
    expect(operands[0]).toMatchObject({ role: "condition", quantity: { value: 2, unit: "dose" } });
    expect(operands[1]).toMatchObject({ coding: { code: "422587007" } });
    expect(operands[2]).toMatchObject({ coding: { code: "386661006" } });
  });

it.each(["(nausea), dizziness and fever", "[nausea], dizziness and fever"])(
  "retains surrounding source punctuation on the coded finding in %s", source => {
    const operands = selectedList(source);
    expect(operands).toHaveLength(3);
    expect(operands[0]).toMatchObject({ coding: { code: "422587007" } });
  });

it("keeps Unicode spelling reachability separate from exact configured identity", () => {
  const operands = selectedList("ΟΣΑ, dizziness and fever", { locale: "en",
    symptomMap: { "οσα": { text: "ΟΣΑ", coding: { system: "urn:test", code: "configured" } } } });
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text: "ΟΣΑ", coding: { system: "urn:test", code: "configured" } });
});

it("retains the atom's ordinary state normalization beside registered morphology", () => {
  const locale = "qx-condition-state-projection", base = getAdviceLocaleAdapter("en");
  registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: {
    ...base.medicationConditions!, stateLeads: [/^the\s+patient\s+reports\s+/iu],
    registeredStateLeads: [/^the\s+patient\s+/iu]
  } });
  const operands = selectedList("the patient reports nausea, dizziness and fever", { locale });
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text: "the patient reports nausea", coding: { code: "422587007" } });
  expect(operands[1]).toMatchObject({ coding: { code: "404640003" } });
  expect(operands[2]).toMatchObject({ coding: { code: "386661006" } });
});

it("retains a configured finding beside a coded situation after an optional state head", () => {
  const operands = selectedList("there is A , missed dose and fever", { locale: "en",
    symptomMap: { A: { text: "configured finding", coding: { system: "urn:test", code: "finding-a" } } } });
  expect(operands).toHaveLength(3);
  expect(operands[0]).toMatchObject({ text: "there is A", coding: { system: "urn:test", code: "finding-a" } });
  expect(operands[1]).toMatchObject({ text: "missed dose", role: "condition" });
  expect(operands[2]).toMatchObject({ text: "fever", coding: { code: "386661006" } });
});
