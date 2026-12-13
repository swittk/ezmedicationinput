import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

it.each([
  ["take 1 tablet if pain", " and ", "take 2 tablets if fever"],
  ["take 1 tablet as needed for pain", " ", "take 2 tablets as needed for fever"],
  ["take 1 tablet PRN pain", ", ", "take 2 tablets PRN fever"]
])("keeps each untimed indication on its own dose in %s%s%s", (first, link, second) => {
  for (const view of views(first + link + second)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.amounts?.[0]?.quantity?.value, a.asNeeded, a.syntax?.prn?.reason?.text]))
      .toEqual([[1, true, "pain"], [2, true, "fever"]]);
  }
});

it("keeps an alternative outside a finding before a selected Site and Amount", () => {
  const first = "หยอดตาขวา 1 หยดทุกเช้า เมื่อปวด";
  const second = "หยอดตาซ้าย 2 หยดทุกเย็น เมื่อมีไข้";
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 1, eventClock: { MORN: "08:00", EVE: "18:00" } };
  for (const view of views(first + " หรือ " + second)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [a.target?.coding?.[0]?.code, a.syntax?.prn?.reason?.text]))
      .toEqual([["1290032005", "ปวด"], ["1290031003", "มีไข้"]]);
    expect(() => nextDueDoses(dosage, query)).toThrow(/alternativeChoices/);
    const group = rows[0].choice!.groupId;
    expect(rows[1].choice!.groupId).toBe(group);
    for (const [i, row] of rows.entries()) {
      const branch = { ...query, alternativeChoices: { [group]: row.choice!.branchId } };
      expect(nextDueDoses(dosage, branch)).toEqual([`2027-01-04T${i ? "18" : "08"}:00:00+00:00`]);
      expect(calculateTotalUnits({ dosage, ...branch, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i + 1);
    }
  }
});

it("retains one trailing indication shared across a choice and two indications on a single dose", () => {
  const shared = parseSig("take 1 tablet or take 2 tablets if fever").meta.canonical.course!;
  expect(shared.stages.flatMap(s => s.administrations).map(a => a.syntax?.prn?.reason?.text)).toEqual(["fever", "fever"]);
  const single = parseSig("take 1 tablet if pain or fever").meta.canonical.course!;
  expect(single.stages.flatMap(s => s.administrations).map(a => a.syntax?.prn?.reason?.text)).toEqual(["pain or fever"]);
});
