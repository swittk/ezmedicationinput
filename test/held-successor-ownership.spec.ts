import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["at 21:00", { clocks: ["21:00:00"] }],
  ["at 21:00.", { clocks: ["21:00:00"] }],
  ["at bedtime", { anchors: ["HS"] }],
  ["at bedtime.", { anchors: ["HS"] }],
] as const)("keeps an independent scheduled dose outside an earlier hold (%s)", (suffix, recurrence) => {
  const source = "Take 1 tablet by mouth twice daily, hold if dizzy; take 2 tablets by mouth " + suffix;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    for (let i = 0; i < members.length; i++) {
      expect(members[i].amounts?.[0]?.quantity?.value).toBe(i + 1);
      expect(members[i].route?.coding?.[0]?.code).toBe("26643006");
    }
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(members[0].predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
    expect(members[1].predicate).toBeUndefined();
    expect(members[1].schedule?.recurrence).toMatchObject(recurrence);
  }
});
