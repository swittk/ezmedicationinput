import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { AdviceArgumentRole } from "../src/types";

describe("a referenced dose receives the final predicate without an extra delimiter", () => {
  it.each([
    ["Take 5 capsules once, then take 2 capsules 3 days after the first dose if dizzy", 5, 2, 3, "cap", "if dizzy", "if"],
    ["รับประทาน 4 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 2 วัน ถ้ายังคลื่นไส้", 4, 1, 2, "tab", "ถ้ายังคลื่นไส้", "if"],
    ["Take 2 tablets once, then take 1 tablet 7 days after the first dose unless fever", 2, 1, 7, "tab", "unless fever", "unless"],
    ["Take 3 tablets once, then take 1 tablet 4 days after the first dose only if nausea persists", 3, 1, 4, "tab", "only if nausea persists", "if"]
  ] as const)("retains the primary amount and scopes only the referenced one: %s", (source, primary, dependent, days, unit, text, kind) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: primary, unit });
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[0].predicate).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!, guard = graph.relations!.find(link => link.text === text)!;
      expect(guard.kind).toBe(kind);
      expect(graph.actions[guard.toActionIndex].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: dependent, unit } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, quantity: { value: days, unit: "d" } })
      ]));
    }
  });
});
