import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function roundTrips(input: string) {
  const sig = parseSig(input);
  expect(sig.meta.leftoverText).toBeFalsy();
  return [sig.meta.canonical.course!, sig.fhir, sig.fhirNext, toFhirR5Dosages(sig.fhir, sig.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  "Dissolve 1 tablet in water every 8 hours, then drink.",
  "ละลายยา 1 เม็ดในน้ำทุก 8 ชั่วโมง แล้วดื่ม"
])("keeps the selected amount and period on the authored preparation-to-consumption link: %s", input => {
  for (const view of roundTrips(input)) {
    const [stage] = importCanonicalCourse(view).stages;
    expect(stage.administrations).toHaveLength(1);
    const [row] = stage.administrations;
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "drink"]);
    expect(graph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    expect(graph?.relations).toMatchObject([{ kind: "then", fromActionIndex: 0, toActionIndex: 1 }]);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(view, { from, orderedAt: from, timeZone: "UTC", limit: 3 })).toEqual([
      "2027-01-04T00:00:00+00:00", "2027-01-04T08:00:00+00:00", "2027-01-04T16:00:00+00:00"
    ]);
  }
});

it("does not let the transfer swallow an independent measured successor", () => {
  for (const view of roundTrips("Dissolve 1 tablet in water every 8 hours, then take 2 tablets.")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(rows[0].syntax?.instructionGraph?.primaryOwnership?.administrationActionIndex).toBeUndefined();
    expect(rows[1].schedule?.recurrence).toBeUndefined();
  }
});

it("retains the original cadence warning and two genuine consumer alternatives", () => {
  const input = "ละลายยา 1 เม็ดในน้ำวันเว้นวัน แล้วดื่มตอนเช้าหรือก่อนนอน";
  expect(parseSig(input).warnings).toContain("Avoid ambiguous timing abbreviation QOD.");
  for (const view of roundTrips(input)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows[0].choice?.groupId).toBeDefined();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const row of rows) {
      expect(row.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "d" });
      expect(row.syntax?.instructionGraph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    }
  }
});
