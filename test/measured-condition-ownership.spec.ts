import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  const course = parsed.meta.canonical.course;
  if (!course) throw new Error("Missing administration course");
  return [course, parsed.fhir, parsed.fhirNext].map(input =>
    importCanonicalCourse(input).stages.flatMap(stage => stage.administrations));
}

for (const [source, action, conditions] of [
  ["Take 1 tablet before breakfast, hold if dizzy; Take 2 tablets after dinner, hold if vomiting", "hold", ["404640003", "422400008"]],
  ["กิน 1 เม็ด เวลา 08:00, งดยาถ้าเวียนศีรษะ; กิน 2 เม็ด เวลา 20:00, งดยาถ้าคลื่นไส้", "งดยา", ["404640003", "422587007"]]
] as const) {
  it("keeps each condition with its measured recipient in " + source, () => {
    for (const rows of views(source)) {
      expect(rows).toHaveLength(2);
      for (const [index, member] of rows.entries()) {
        const start = index ? source.lastIndexOf(action) : source.indexOf(action);
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions).toMatchObject([{ span: { start } }]);
        expect(graph?.relations).toMatchObject([{
          kind: "if", toActionIndex: 0, condition: { coding: { code: conditions[index] } }
        }]);
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state" } });
        expect(member.amounts?.[0]?.quantity?.value).toEqual(index + 1);
      }
    }
  });
}

it("does not lend the first condition to the following dose", () => {
  for (const rows of views("Take 1 tablet at 08:00, hold if dizzy; take 2 tablets at 20:00")) {
    expect(rows).toHaveLength(2);
    expect(rows[0].predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
    expect(rows[1].predicate).toBeUndefined();
    expect(rows[1].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
  }
});

it("preserves each authored occurrence even when the warnings have the same words", () => {
  const source = "Take 1 tablet at 08:00, hold if dizzy; Take 2 tablets at 20:00, hold if dizzy; Take 3 tablets at 22:00, hold if dizzy";
  for (const rows of views(source)) {
    expect(rows.map(row => row.syntax?.instructionGraph?.actions.map(action => action.span?.start)))
      .toEqual([[source.indexOf("hold")], [source.indexOf("hold", source.indexOf("hold") + 1)], [source.lastIndexOf("hold")]]);
  }
});

it.each([
  ["Take 2.5 mL by mouth twice daily; hold if dizzy.", 2.5, "mL"],
  ["Take 1 tablet by mouth twice daily; hold if dizzy.", 1, "tab"]
] as const)("keeps the dose, route and cadence under a trailing hold: %s", (source, amount, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amounts: [{ quantity: { value: amount, unit } }],
      route: { coding: [{ code: "26643006" }] },
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } },
      predicate: { kind: "not", condition: { kind: "state", name: "dizzy" } }
    });
    expect(rows[0].syntax?.instructionGraph?.relations).toMatchObject([
      { kind: "if", targetBindingComplete: true, condition: { coding: { code: "404640003" } } }
    ]);
  }
});
