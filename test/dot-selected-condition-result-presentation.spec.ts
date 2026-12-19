import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign, parseInstructionActions } from "../src/parser";

it("recognizes the authored Result without invoking an output provider during the chart", () => {
  const source = "Continue until the rash subsides";
  const adapter = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...adapter, renderConditionResolution() {
    calls++;
    return "rash is no longer present";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    expect(parseInstructionActions(source).flatMap(frame => frame.args)).toContainEqual(expect.objectContaining({
      role: "result", text: "the rash subsides", i18n: expect.objectContaining({ en: "rash is no longer present" })
    }));
    expect(calls).toBe(1);
    expect(parseSig(source).longText).toContain("rash is no longer present");
  } finally { registerInstructionActionLocaleAdapter(adapter); }
});
