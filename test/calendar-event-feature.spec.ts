import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";

it("keeps the calendar determiner well typed on an event and its daughters", () => {
  for (const source of ["Take 1 tablet each morning", "Take 1 tablet each morning and evening",
    "Take 1 tablet before each meal and at bedtime"]) {
    const selected = parseClauseSign(source)!;
    expect(selected).toBeDefined();
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  }
});
