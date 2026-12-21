import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";

describe("a condition on a referenced dose with its own material", () => {
  it.each([
    ["Take 3 tablets once, then take 2 tablets 4 days after the first dose with water if nauseated.", "water", AdviceRelation.With, "if nauseated"],
    ["รับประทาน 3 เม็ด ครั้งเดียว แล้วรับประทาน 2 เม็ด หลังครั้งแรก 4 วัน นาน 3 วัน โดยไม่มีนม ถ้ายังคลื่นไส้.", "นม", AdviceRelation.Without, "ถ้ายังคลื่นไส้"]
  ] as const)("keeps the material, reference and predicate together: %s", (source, material, relation, guard) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(rows[0].predicate).toBeUndefined();
      expect(rows[0].asNeeded).not.toBe(true);
      const graph = rows[0].syntax!.instructionGraph!, edge = graph.relations!.find(link => link.text === guard)!;
      expect(graph.actions[edge.toActionIndex].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, quantity: { value: 4, unit: "d" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Substance, relation, text: material })
      ]));
    }
  });
});
