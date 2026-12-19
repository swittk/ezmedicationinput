import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign, parseInstructionActions } from "../src/parser";

it("recognizes a Material qualifier without speculative provider composition", () => {
  const source = "Rinse with warm water before use. Do not swallow";
  const stock = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...stock, materialQualifier: {
    ...stock.materialQualifier!,
    compose(head, modifier) { calls++; return stock.materialQualifier!.compose(head, modifier); }
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const selected = parseInstructionActions(source);
    const material = selected.find(frame => frame.predicate.lemma === "rinse")?.args.find(arg => arg.text === "warm water");
    expect(material).toMatchObject({ i18n: { en: "warm water", th: "น้ำอุ่น" } });
    expect(calls).toBe(1);
    expect(parseSig(source).longText).toContain("warm water");
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
