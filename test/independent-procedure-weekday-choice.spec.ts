import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 60, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15", HS: "21:45" }
};

function checkProcedure(prefix: string, end: string, expected: string[][], steps?: string[]) {
  const parsed = parseSig(prefix + " Take 2 capsules in the morning and at bedtime on " + end);
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(raw)) as typeof raw;
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows[0].choice).toBeUndefined();
    const actions = rows[0].syntax?.instructionGraph?.actions;
    if (steps) expect(actions?.map(a => a.predicate.lemma)).toEqual(steps);
    expect(actions?.some(a => a.predicate.lemma === "rinse")).toBe(true);
    expect(rows[0].asNeeded || actions?.some(a => a.args.some(arg => arg.text === "as needed"))).toBe(true);
    const group = rows[1].choice!.groupId;
    const branches = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      expect(row.choice?.groupId).toBe(group);
      expect(row.asNeeded).toBeFalsy();
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
      branches.add(row.choice!.branchId);
    }
    const times: string[][] = [];
    for (const id of branches) {
      const points = nextDueDosesDetailed(input, { ...week, alternativeChoices: { [group]: id } });
      const due: string[] = [];
      for (const point of points) {
        if (point.time >= "2027-01-11" || point.administration.amounts?.[0]?.quantity?.unit !== "cap") continue;
        expect(point.asNeeded).toBeFalsy();
        due.push(point.time.slice(8, 16));
      }
      times.push(due);
    }
    expect(times).toEqual(expected);
  }
}

it("keeps the rinse indication outside the measured alternatives when a hold splits the first day", () => {
  checkProcedure("Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed.",
    "Tuesdays or Thursdays, hold the morning dose on Tuesday.", [["05T21:45"], ["07T07:15", "07T21:45"]]);
});

it("keeps the full transferred procedure when the hold belongs to the second alternative", () => {
  checkProcedure("Shake well. Pour 3 mL into the palm. Rub into the scalp, then rinse the scalp twice daily as needed.",
    "Thursdays or Tuesdays, hold the morning dose on Tuesday.", [["07T07:15", "07T21:45"], ["05T21:45"]],
    ["shake", "pour", "rub", "rinse"]);
});

it("keeps the preceding transfer local when a hold splits the last day without a terminal stop", () => {
  checkProcedure("Pour 3 mL into the palm. Rub into the scalp, then rinse the scalp twice daily as needed.",
    "Fridays or Mondays, hold the bedtime dose on Monday", [["08T07:15", "08T21:45"], ["04T07:15"]]);
});

it("keeps a local procedure independent of the second weekday and its hold in source order", () => {
  const prefix = "Rub into the scalp, then rinse the scalp twice daily as needed.";
  checkProcedure(prefix, "Tuesdays or Thursdays, hold the bedtime dose on Thursday.",
    [["05T07:15", "05T21:45"], ["07T07:15"]]);
  checkProcedure(prefix, "Thursdays or Tuesdays, hold the morning dose on Tuesday.",
    [["07T07:15", "07T21:45"], ["05T21:45"]]);
});
