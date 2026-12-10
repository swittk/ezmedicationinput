import { describe, expect, it } from "vitest";

import { AdviceArgumentRole, AdviceRelation } from "../src/index";

import * as full628888 from "../src/index";

describe("FULL6288888445 selected action and condition wording", () => {
  const A = AdviceArgumentRole, R = AdviceRelation;

  it("B07 prints one patch amount alongside the named Thai target and on its own", () => {
    for (const sourceText of ["แปะ แผ่นยา 1 แผ่น", "แปะ 1 แผ่น"]) {
      const actions = full628888.parseInstructionActions(sourceText);
      const before = structuredClone(actions);
      expect(actions).toHaveLength(1);
      const amounts = actions[0].args.filter(arg => arg.role === A.Amount);
      expect(amounts).toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      const objects = actions[0].args.filter(arg => arg.role === A.Object);
      if (sourceText.includes("แผ่นยา")) expect(objects).toMatchObject([{ text: "แผ่นยา 1 แผ่น" }]);
      else expect(objects).toHaveLength(0);
      const preview = full628888.realizeInstructionGraph({ sourceText, actions }, "th")!;
      expect(preview).toContain("แปะ");
      if (objects.length) expect(preview).toContain("แผ่นยา");
      expect(preview.match(/\d+/gu)).toEqual(["1"]);
      expect(preview).toMatch(/1\s*แผ่น/u);
      expect(actions).toStrictEqual(before);
    }
  });
});
