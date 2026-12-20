import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const due = { from: "2026-12-20T00:00:00Z", orderedAt: "2026-12-20T00:00:00Z", timeZone: "UTC", limit: 8 };

function readings(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(wire => {
      const input = structuredClone(wire);
      return { input, rows: importCanonicalCourse(input).stages.flatMap(stage => stage.administrations) };
    });
}

it.each([2, 4, 8])("preserves each of %i warning-and-adjustment sentences without crossing predecessors", count => {
  const text: string[] = [];
  for (let i = 0; i < count; i++)
    text.push("Take " + (i + 1) + " mL now, do not remove the patch daily, then increase to " + (i + 2) + " mL twice daily.");
  for (const { rows } of readings(text.join(" "))) {
    expect(rows).toHaveLength(2 * count);
    for (let i = 0; i < count; i++) {
      const first = rows[2 * i], next = rows[2 * i + 1];
      expect(first.amounts?.[0].quantity).toMatchObject({ value: i + 1, unit: "mL" });
      expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(first.phasePredecessors).toEqual([]);
      expect(next.amounts?.[0].quantity).toMatchObject({ value: i + 2, unit: "mL" });
      expect(next.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(next.phasePredecessors).toEqual([2 * i]);
      const localWarning = first.syntax?.instructionGraph?.actions.find(action => action.polarity === "negate");
      expect(localWarning?.predicate.lemma).toBe("remove");
      expect(localWarning?.args.find(arg => arg.role === "time")?.normalized).toBe("QD");
    }
  }
});

it("keeps the original same-track predecessor in every due-dose view", () => {
  const source = "Take 1 tablet now, then increase to 2 tablets at 09:00. Take 3 tablets now, then increase to 4 tablets at 10:00.";
  for (const { input, rows } of readings(source)) {
    expect(rows.map(row => row.phasePredecessors)).toEqual([[], [0], [], [2]]);
    expect(nextDueDosesDetailed(input, due).slice(0, 4).map(entry => [entry.time, entry.administration.amounts?.[0].quantity.value]))
      .toEqual([
        ["2026-12-20T00:00:00+00:00", 1], ["2026-12-20T00:00:00+00:00", 3],
        ["2026-12-20T09:00:00+00:00", 2], ["2026-12-20T10:00:00+00:00", 4]
      ]);
  }
});

it("keeps true choices and guards if they do not belong to the phase adjustment", () => {
  const prefix = "Take 1 tablet now, then increase to 2 tablets daily. ";
  for (const { rows } of readings(prefix + "Take 3 tablets daily or take 4 tablets at bedtime.")) {
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2, 3, 4]);
    expect(rows[1].phasePredecessors).toEqual([0]);
    expect(rows[2].choice?.groupId).toBeDefined();
    expect(rows[3].choice?.groupId).toBe(rows[2].choice?.groupId);
    expect(rows[3].choice?.branchId).not.toBe(rows[2].choice?.branchId);
  }
  for (const { rows } of readings(prefix + "If dizzy, take 3 tablets as needed.")) {
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2, 3]);
    expect(rows[1].phasePredecessors).toEqual([0]);
    expect(rows[2].asNeeded).toBe(true);
    expect(rows[2].syntax?.prn?.reason?.coding?.code).toBe("404640003");
  }
});
