import { describe, expect, it } from "vitest";
import { parseInstructionActions } from "../src/index";
import { AdviceArgumentRole, AdvicePolarity } from "../src/types";

it("retains the eight selected actions of the multi-action cleansing instruction", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water; use in the morning in the evening. Do not douche the vagina";
  const actions = parseInstructionActions(source, 0, { locale: "en" });
  expect(actions.map(action => action.predicate.lemma)).toEqual([
    "shake", "pour", "mix", "rub", "clean", "rinse", "use", "douche"
  ]);
  expect(actions.map(action => action.sequenceIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  for (const action of actions) {
    expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
  expect(actions[1].args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
    .toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
  expect(actions[6].args.filter(argument => argument.role === AdviceArgumentRole.Time)
    .map(argument => argument.normalized)).toEqual(["MORN", "EVE"]);
  expect(actions[7].polarity).toBe(AdvicePolarity.Negate);
}, 60_000);


describe("selected transfer Theme and Amount daughters", () => {
  it.each([
    ["pour product 1-2 mL into the palm", "product"],
    ["pour blue compound 2 mL into the cup", "blue compound"],
    ["pour product 1-2 mL", "product"],
    ["เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร", "ผลิตภัณฑ์"]
  ])("keeps the separate measured daughter out of the Theme in %s", (source, expectedTheme) => {
    const [action] = parseInstructionActions(source);
    const theme = action.args.find(argument => argument.role === AdviceArgumentRole.Theme)!;
    const amount = action.args.find(argument => argument.role === AdviceArgumentRole.Amount)!;
    expect(action.predicate.lemma).toBe("pour");
    expect(theme.text).toBe(expectedTheme);
    expect(source.slice(theme.span!.start, theme.span!.end)).toBe(expectedTheme);
    expect(amount.quantity?.unit).toBe("mL");
    expect(source.slice(amount.span!.start, amount.span!.end)).toBe(amount.text);
    expect(theme.span!.end).toBeLessThanOrEqual(amount.span!.start);
    if (expectedTheme === "blue compound") {
      expect(theme.coding).toBeUndefined();
      expect(theme.conceptId).toBeUndefined();
    }
  });

  it("preserves a complete provider-selected Theme containing quantity-shaped text", () => {
    const source = "pour sample 2 mL into the cup";
    const options = { instructionConceptMap: {
      "sample 2 mL": { code: "clinic-sample", role: AdviceArgumentRole.Theme, display: "sample 2 mL" }
    } };
    const before = structuredClone(options);
    const [action] = parseInstructionActions(source, 0, options);
    expect(action.args.find(argument => argument.role === AdviceArgumentRole.Theme)).toMatchObject({
      text: "sample 2 mL", conceptId: "clinic-sample"
    });
    expect(options).toEqual(before);
  });

  it("retains an unknown Theme tail beyond a measured token", () => {
    const [action] = parseInstructionActions("pour blue compound 2 mL stock into the cup");
    expect(action.args.find(argument => argument.role === AdviceArgumentRole.Theme)?.text)
      .toBe("blue compound 2 mL stock");
  });

  it("retains an opaque head when the instruction provider declines it", () => {
    const [action] = parseInstructionActions("pour blue compound 2 mL into the cup", 0, {
      instructionConceptMap: () => undefined
    });
    const theme = action.args.find(argument => argument.role === AdviceArgumentRole.Theme)!;
    expect(theme).toMatchObject({ text: "blue compound", normalized: "blue compound" });
    expect(theme.coding).toBeUndefined();
    expect(theme.conceptId).toBeUndefined();
  });
});
