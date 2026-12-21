import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [fresh(p.meta.canonical.course!), fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))];
}

describe("a measured application’s registered companion after Site and Manner", () => {
  const provider: ParseOptions = { instructionConceptMap: {
    "clinic nectar": { code: "clinic-nectar", display: "clinic nectar", role: AdviceArgumentRole.Substance }
  } };
  it.each([
    ["Reapply 2 g to the marked area gently with clinic nectar", "reapply", 2, "clinic-nectar", provider],
    ["Reapply 2 g gently to the marked area with clinic nectar", "reapply", 2, "clinic-nectar", provider],
    ["ทายา 1 กรัม บริเวณเข่าซ้ายเบาๆ พร้อมน้ำ", "apply", 1, "water", undefined]
  ] as const)("keeps the selected companion on its actual Method in %s", (source, method, amount, substance, options) => {
    for (const wire of views(source, options)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.map(amt => amt.quantity)).toMatchObject([{ value: amount, unit: "g" }]);
      const actions = rows[0].syntax?.instructionGraph?.actions;
      expect(actions?.map(action => action.predicate.lemma)).toEqual([method]);
      const args = actions![0].args;
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject([
        { conceptId: substance, relation: AdviceRelation.With }
      ]);
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Site)).toHaveLength(1);
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Manner)).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toBeUndefined();
    }
  });

  it("does not borrow a separate dose’s water or make signed application executable", () => {
    for (const wire of views("Reapply 1 g to the marked area slowly. Take 2 tablets with water.")) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([{ value: 1, unit: "g" }, { value: 2, unit: "tab" }]);
      expect(rows[0].syntax?.instructionGraph?.actions[0].args.some(arg => arg.role === AdviceArgumentRole.Substance)).toBe(false);
      expect(formatSig(wire, "long")).toMatch(/Take 2 tablets[^.]*\. Take with water\./u);
    }
    for (const wire of views("Do not reapply 1 g to the marked area slowly with water")) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.every(row => !row.amounts?.length)).toBe(true);
      expect(rows[0].syntax?.instructionGraph?.actions[0].polarity).toBe(AdvicePolarity.Negate);
    }
  });
});
