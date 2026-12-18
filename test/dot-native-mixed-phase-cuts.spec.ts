import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps dated drops and local before/after instructions on their own source spans", () => {
  const source = "Inhale 2 puffs then rinse mouth after 5 minutes; " +
    "1 drop OD QID x7d then BID; 1 drop OS QID from 2026-10-25 for 7 days then BID x7d; " +
    "Inhale 2 puffs then rinse mouth after 5 minutes";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const members = course.stages.flatMap(stage => stage.administrations);
    const details = members.map(member => [member.amounts?.[0]?.quantity?.value, member.amounts?.[0]?.quantity?.unit,
      member.target?.coding?.[0]?.code]);
    expect(details).toEqual([
      [2, "puff", undefined], [undefined, undefined, undefined],
      [1, "drop", "1290032005"], [1, "drop", "1290032005"],
      [1, "drop", "1290031003"], [1, "drop", "1290031003"],
      [2, "puff", undefined], [undefined, undefined, undefined]
    ]);
    expect(members[4].schedule?.recurrence?.calendarWindow?.start).toBe("2026-10-25");
    expect(members[5].phasePredecessors).toEqual([4]);
    expect(members[2].phaseEnd?.displacement).toMatchObject({ value: 7, code: "d" });
    expect(members[1].text).toBe("Rinse mouth after 5 minutes.");
    expect(members[7].text).toBe("Rinse mouth after 5 minutes.");
  }
});

it("keeps each closed section on its own dated-program side across fresh wire forms", () => {
  const local = "Inhale 2 puffs then rinse mouth after 5 minutes";
  const source = [local, local, local, "1 drop OD QID x7d then BID",
    "1 drop OS QID from 2026-10-25 for 7 days then BID x7d", local, local, local].join("; ");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(structuredClone(form)).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(16);
    for (const base of [0, 2, 4, 10, 12, 14]) {
      expect(members[base].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(members[base + 1].text).toBe("Rinse mouth after 5 minutes.");
    }
    expect(members[6].target?.coding?.[0]?.code).toBe("1290032005");
    expect(members[8].target?.coding?.[0]?.code).toBe("1290031003");
    expect(members[8].schedule?.recurrence?.calendarWindow?.start).toBe("2026-10-25");
    expect(members[9].phasePredecessors).toEqual([8]);
  }
});
