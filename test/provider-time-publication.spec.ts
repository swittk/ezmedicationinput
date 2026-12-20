import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const provider = {
  instructionConceptMap: {
    "clinic bell": { display: "Clinic bell", aliases: ["wardbell"], code: "WARD_NOON",
      role: AdviceArgumentRole.Time, eventTiming: EventTiming.Noon },
    restbell: { display: "Rest bell", code: "WARD_REST", role: AdviceArgumentRole.Time, eventTiming: EventTiming["Before Sleep"] }
  }
};
const interval = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1,
  eventClock: { NOON: "11:30", HS: "21:45" }
};

function wires(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["wardbell", "NOON", "11:30"],
  ["the clinic bell", "NOON", "11:30"],
  ["restbell", "HS", "21:45"]
] as const)("publishes the original declared Event Timing at %s", (term, code, time) => {
  const parsed = parseSig("Take 1 tablet at " + term + ".", provider);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual([code]);
    expect(nextDueDoses(wire, interval)).toEqual(["2027-01-04T" + time + ":00+00:00"]);
  }
});

it("keeps the original registered Time independent of a following medication", () => {
  const parsed = parseSig("Take 1 tablet at wardbell. Take 3 mL daily.", provider);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.map(amount => [amount.quantity.value, amount.quantity.unit]))).toEqual([[[1, "tab"]], [[3, "mL"]]]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});

it("keeps both real paths for a locally registered timing choice", () => {
  const parsed = parseSig("Take 1 tablet at wardbell or at restbell.", provider);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["NOON"], ["HS"]]);
    expect(rows[0].choice?.groupId).toBeDefined();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it("honors a provider's registered timing when its wording also names a stock event", () => {
  const parsed = parseSig("Take 1 tablet at noon.", { instructionConceptMap: {
    noon: { display: "Local rest point", code: "LOCAL_REST", role: AdviceArgumentRole.Time,
      eventTiming: EventTiming["Before Sleep"] }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});

it("does not invent an executable event for a provider Time without a declared timing", () => {
  const parsed = parseSig("Take 1 tablet at check-in.", { instructionConceptMap: {
    "check-in": { display: "Check-in", code: "CHECK_IN", role: AdviceArgumentRole.Time }
  } });
  for (const wire of wires(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1]);
    expect(rows[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
  }
});
