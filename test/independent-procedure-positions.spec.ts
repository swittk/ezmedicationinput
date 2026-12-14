import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const prefix = "If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily; then ";

it("keeps a local clock on a procedure without donating the preceding dose or cadence", () => {
  const result = parseSig(prefix + "rinse the mouth with water at 8 pm.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows: Array<(typeof course.stages)[number]["administrations"][number]> = [];
    for (const stage of course.stages) for (const row of stage.administrations) rows.push(row);
    expect(rows).toHaveLength(2);
    const [apply, rinse] = rows;
    expect(apply.method?.text).toBe("Apply");
    expect(apply.schedule?.recurrence?.frequency).toBe(2);
    expect(rinse.method?.text).toBe("Rinse");
    expect(rinse.schedule?.recurrence?.frequency).toBeUndefined();
    expect(rinse.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    expect(rinse.amounts?.length ?? 0).toBe(0);
  }
});

it("retains both independent procedure positions even when the native linker shares a phase", () => {
  const result = parseSig(prefix + "wash the face at bedtime; then rinse the mouth with water in the morning.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows: Array<(typeof course.stages)[number]["administrations"][number]> = [];
    for (const stage of course.stages) for (const row of stage.administrations) rows.push(row);
    expect(rows.map(row => [row.method?.text, row.schedule?.recurrence?.frequency, row.schedule?.recurrence?.anchors]))
      .toEqual([["Apply", 2, undefined], ["Wash", undefined, ["HS"]], ["Rinse", undefined, ["MORN"]]]);
    expect(rows[0].syntax?.instructionGraph?.relations?.some(relation =>
      relation.kind === "if" && relation.toActionIndex === 0)).toBe(true);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].amounts?.length ?? 0).toBe(0);
      expect(rows[i].syntax?.instructionGraph?.relations?.some(relation => relation.kind === "if") ?? false).toBe(false);
    }
  }
});
