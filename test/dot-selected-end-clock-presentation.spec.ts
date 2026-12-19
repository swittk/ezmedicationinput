import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign } from "../src/parser";

it("renders the selected clinical ending clock without turning it into a dose clock", () => {
  const source = "Take 1 tablet BID until surgery at 08:00";
  const stock = getInstructionActionLocaleAdapter("th"); let called = 0;
  registerInstructionActionLocaleAdapter({ ...stock, directTime() {
    called++;
    return "ตอนแปดโมง";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(called).toBe(0);
    const result = parseSig(source);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
    expect(result.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
    expect(result.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? []))
      .toContainEqual(expect.objectContaining({ text: "until surgery at 08:00",
        i18n: expect.objectContaining({ th: expect.stringContaining("ตอนแปดโมง") }) }));
    expect(called).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
