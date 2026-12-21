import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { AdviceArgumentRole } from "../src/types";

describe("the comma before a referenced follow-up's own predicate", () => {
  it.each([
    ["Take 3 tablets once, then take 2 tablets 4 days after the first dose, if nausea persists.", "if nausea persists"],
    ["รับประทาน 3 เม็ด ครั้งเดียว แล้วรับประทาน 2 เม็ด หลังครั้งแรก 4 วัน, ถ้ายังคลื่นไส้.", "ถ้ายังคลื่นไส้"]
  ])("retains the initial dose and scopes only the referenced amount: %s", (source, condition) => {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
      JSON.parse(JSON.stringify(result.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[0].predicate).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!, edge = graph.relations!.find(link => link.text === condition)!;
      const action = graph.actions[edge.toActionIndex];
      expect(action.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, quantity: { value: 4, unit: "d" } })
      ]));
    }
  });
});
