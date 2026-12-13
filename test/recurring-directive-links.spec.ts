import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [locale, connector, stages, choice] of [
  ["en", ", ", 1, false], ["en", "; then ", 2, false], ["en", ". Then ", 2, false],
  ["en", " and ", 1, false], ["en", " or ", 1, true],
  ["th", " แล้ว", 2, false], ["th", ", ", 1, false], ["th", " หรือ", 1, true]
] as const) {
  const first = locale === "en" ? "Take Averin daily" : "กิน Averin วันละครั้ง";
  const second = locale === "en" ? "take Belora twice daily" : "กิน Belora วันละ 2 ครั้ง";
  const source = first + connector + second;
  it(`keeps the declared relationship in ${source}`, () => {
    const result = parseSig(source, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    for (const value of [course, result.fhir, result.fhirNext]) {
      const imported = importCanonicalCourse(value);
      expect(imported.stages).toHaveLength(stages);
      const [a, b] = imported.stages.flatMap(stage => stage.administrations);
      expect([a, b].map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 2]);
      expect([a, b].map(m => m.syntax?.instructionGraph?.actions[0]?.args[0].text)).toEqual(["Averin", "Belora"]);
      if (choice) {
        expect(a.choice?.groupId).toBeTruthy();
        expect(b.choice?.groupId).toBe(a.choice?.groupId);
        expect(b.choice?.branchId).not.toBe(a.choice?.branchId);
      } else expect([a.choice, b.choice]).toEqual([undefined, undefined]);
    }
  });
}

it("limits a choice to its own independently punctuated command", () => {
  const parsed = parseSig("Take Averin daily; take Belora twice daily or take Celorin daily; take Delora twice daily",
    { locale: "en" });
  const course = parsed.meta.canonical.course;
  if (!course) throw new Error("Missing course");
  for (const value of [course, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(rows.map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 2, 1, 2]);
    expect([rows[0].choice, rows[3].choice]).toEqual([undefined, undefined]);
    expect(rows[1].choice?.groupId).toBeTruthy();
    expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it("keeps the first command outside a subsequent choice of one or two actions", () => {
  const parsed = parseSig("Take Averin daily; take Belora twice daily and take Celorin daily or take Delora twice daily",
    { locale: "en" });
  const course = parsed.meta.canonical.course;
  if (!course) throw new Error("Missing course");
  for (const value of [course, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(4);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[1].choice?.groupId).toBeTruthy();
    expect(rows[2].choice).toEqual(rows[1].choice);
    expect(rows[3].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[3].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});
