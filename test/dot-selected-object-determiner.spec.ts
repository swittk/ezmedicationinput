import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";
import { parseClauseSign, parseInstructionActions } from "../src/parser";

it("keeps the selected doctor reference without rendering its determiner in the chart", () => {
  const source = "Call your doctor if the rash persists";
  const stock = getInstructionActionLocaleAdapter("th");
  let calls = 0;
  registerInstructionActionLocaleAdapter({ ...stock, realizeObjectDeterminer() {
    calls++;
    return "แพทย์ประจำตัว";
  } });
  try {
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    const selected = parseInstructionActions(source);
    expect(selected.find(frame => frame.predicate.lemma === "call")?.args).toContainEqual(expect.objectContaining({
      role: "object", text: "your doctor", i18n: expect.objectContaining({ en: "your doctor", th: "แพทย์ประจำตัว" })
    }));
    expect(calls).toBe(1);
  } finally { registerInstructionActionLocaleAdapter(stock); }
});
