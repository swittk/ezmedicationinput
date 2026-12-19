import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign } from "../src/parser";

it("does not realize an observed dose count while the chart tests its scope", () => {
  const source="If you miss 2 doses, take 1 tablet";
  const stock = getInstructionActionLocaleAdapter("en");
  let calls=0;
  registerInstructionActionLocaleAdapter({ ...stock, renderCountedAdviceSituation(value) {
    calls++;
    return stock.renderCountedAdviceSituation?.(value);
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const selected=parseSig(source);
    expect(selected.longText).toContain("2 doses");
    for (const clause of selected.meta.canonical.clauses) {
      const condition = expect.objectContaining({ quantity: { unit: "dose", value: 2 },
        i18n: expect.objectContaining({ en: "you miss 2 doses", th: "ลืมยา 2 ครั้ง" }) });
      expect(clause.instructionScopes).toContainEqual(expect.objectContaining({ condition }));
      expect(clause.instructionGraph?.relations).toContainEqual(expect.objectContaining({ condition }));
    }
    expect(calls).toBeGreaterThan(0);
  } finally {registerInstructionActionLocaleAdapter(stock);}
});
