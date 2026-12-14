import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const source = "If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily; " +
  "then rinse the mouth with water at bedtime.";

it("closes a guarded procedure, measured treatment, and independently timed procedure without crossing owners", () => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows: Array<(typeof course.stages)[number]["administrations"][number]> = [];
    for (const stage of course.stages) for (const row of stage.administrations) rows.push(row);
    expect(rows).toHaveLength(2);
    const [apply, rinse] = rows;
    expect(apply.method?.text).toBe("Apply");
    expect(apply.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(apply.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(apply.target?.text).toBe("wound");
    expect(apply.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.span])).toEqual([
      ["rinse", { start: 12, end: 38 }]
    ]);
    expect(apply.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: "itching" })
    }));
    expect(rinse.method?.text).toBe("Rinse");
    expect(rinse.amounts?.length ?? 0).toBe(0);
    expect(rinse.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(rinse.schedule?.recurrence?.frequency).toBeUndefined();
    expect(rinse.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.span])).toEqual([
      ["rinse", { start: 87, end: 124 }]
    ]);
    expect(rinse.syntax?.instructionGraph?.relations?.some(relation => relation.kind === "if") ?? false).toBe(false);
  }
});
