import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign, parseInstructionActions } from "../src/parser";

it("does not ask a wording provider to render a speculative qualified site", () => {
  const source = "Apply 1 g to skin where itchy";
  const adapter = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...adapter, bodySiteRestriction() {
    calls++;
    return "where itching persists";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const selected = parseInstructionActions(source);
    expect(selected[0].args).toContainEqual(expect.objectContaining({
      role: "site", text: "skin where itchy", normalized: "the skin where itching persists"
    }));
    expect(calls).toBe(1);
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].dose?.value).toBe(1);
    expect(parsed.longText).toContain("where itching persists");
  } finally { registerInstructionActionLocaleAdapter(adapter); }
});

it("keeps the qualified restriction on its selected coordinated site wording", () => {
  const source = "Apply to arm or leg where itchy";
  const adapter = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...adapter, bodySiteRestriction() {
    calls++;
    return "where itching persists";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    expect(parseInstructionActions(source).flatMap(frame => frame.args)).toContainEqual(expect.objectContaining({
      role: "site", text: "arm or leg where itchy",
      i18n: expect.objectContaining({ en: "the arm or the leg where itching persists" })
    }));
    expect(calls).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(adapter); }
});

it("inflects the selected Site on a compound Action without calling the provider during selection", () => {
  const adapter = getInstructionActionLocaleAdapter("en");
  const source = "You should close eyes for 1 minute";
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...adapter, matchedSiteObject() {
    calls++;
    return "the paired eyes";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    expect(parseInstructionActions(source).flatMap(frame => frame.args)).toContainEqual(expect.objectContaining({
      role: "site", i18n: expect.objectContaining({ en: "the paired eyes" })
    }));
    expect(calls).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(adapter); }
});

it("keeps primitive Site object wording out of speculative anatomy lookup", () => {
  const source = "Apply 1 g to skin where itchy";
  const stock = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject(features) {
    calls++;
    return features.kind === "nominal" && features.text === "skin" ? "the selected skin" : stock.bodySiteObject!(features);
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const materialized = parseInstructionActions(source).flatMap(frame => frame.args);
    expect(materialized).toContainEqual(expect.objectContaining({
      role: "site", text: "skin where itchy", i18n: expect.objectContaining({ en: "the selected skin where itchy" })
    }));
    expect(calls).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
