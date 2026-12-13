import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [locale, first, second, a, b, unit, x, y] of [
  ["en", "Take Averin daily", "Take Belora twice daily", "Take Averin", "Take Belora", "d", 1, 2],
  ["en", "Take Averin twice daily", "Take Belora once daily", "Take Averin", "Take Belora", "d", 2, 1],
  ["th", "กิน Averin วันละครั้ง", "กิน Belora วันละ 2 ครั้ง", "กิน Averin", "กิน Belora", "d", 1, 2],
  ["en", "Take Averin every 4 hours", "Take Belora every 8 hours", "Take Averin", "Take Belora", "h", 4, 8],
  ["en", "Take Averin daily", "Take Belora daily", "Take Averin", "Take Belora", "d", 1, 1]
] as const) {
  it(`preserves each recurrence in ${first} and ${second}`, () => {
    const result = parseSig(first + "; " + second, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    for (const input of [course, result.fhir, result.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.patientInstruction)).toEqual([a, b]);
      expect(members.map(m => m.syntax?.instructionGraph?.actions.map(action => action.sourceText))).toEqual([[a], [b]]);
      expect(members.map(m => m.schedule?.recurrence?.periodUnit)).toEqual([unit, unit]);
      expect(members.map(m => m.schedule?.recurrence?.[unit === "d" ? "frequency" : "period"])).toEqual([x, y]);
      for (const member of members) expect(member.amounts?.length ?? 0).toBe(0);
    }
  });
}

for (const [source, index, number] of [
  ["Take 1 tablet daily; Take Belora daily", 0, 1],
  ["Take Averin daily; Take 2 tablets at 20:00", 1, 2]
] as const) {
  it(`retains the single measured argument in ${source}`, () => {
    const result = parseSig(source, { locale: "en" });
    expect(result.meta.leftoverText).toBeFalsy();
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    for (const input of [course, result.fhir, result.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[index].amounts?.[0].quantity?.value).toBe(number);
      expect(members[1 - index].amounts?.length ?? 0).toBe(0);
      expect(members[1 - index].schedule?.recurrence?.frequency).toBe(1);
    }
  });
}
