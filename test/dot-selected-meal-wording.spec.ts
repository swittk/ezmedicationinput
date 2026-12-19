import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign } from "../src/parser";

it("keeps fixed administrations and realizes only the selected meal qualification", () => {
  const source = "1 tab PO at 07:00, 12:00 and 18:00 before meals x7d";
  const stock = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...stock, mealInstruction() {
    calls++;
    return "before each meal";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const result = parseSig(source);
    expect(result.longText.toLowerCase()).toContain("before each meal");
    expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["07:00:00", "12:00:00", "18:00:00"]);
    expect(calls).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
