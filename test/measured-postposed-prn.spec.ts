import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";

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

it.each([
  {
    a: "take 1 tablet every morning for 7 days when in pain",
    b: "take 2 tablets every evening for 3 days when feverish",
    c: "take 1 tablet every afternoon for 5 days when dizzy",
    link: " or ", reasons: ["in pain", "fever", "dizziness"], time: "AFT"
  },
  {
    a: "กิน 1 เม็ดทุกเช้า 7 วัน เมื่อปวด",
    b: "กิน 2 เม็ดทุกเย็น 3 วัน เมื่อมีไข้",
    c: "กิน 1 เม็ดทุกเที่ยง 5 วัน เมื่อเวียนศีรษะ",
    link: " หรือ ", reasons: ["ปวด", "มีไข้", "เวียนศีรษะ"], time: "NOON"
  }
])("selects each dose, duration and reason independently after $a", ({ a, b, c, link, reasons, time }) => {
  for (const view of views([a, b, c].join(link))) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.syntax?.prn?.reason?.text)).toEqual(reasons);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], [time]]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 5]);
    expect(new Set(rows.map(row => row.choice!.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice!.branchId)).size).toBe(3);
  }
});

it("keeps a marked link outside both measured recipients with registered predicate wording", () => {
  const first = "หยอดตาขวา 1 หยดทุกเช้า เมื่อปวด";
  const second = "หยอดตาซ้าย 2 หยดทุกเย็น เมื่อมีไข้";
  const source = first + " และ " + second;
  const original = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      parseConditionPersistence(body) {
        return original.parseConditionPersistence!(body);
      }
    });
    const parsed = parseSig(source);
    const rows = parsed.meta.canonical.course!.stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.syntax?.rawText)).toEqual([first, second]);
    expect(rows.map(row => row.syntax?.prn?.reason?.text)).toEqual(["ปวด", "มีไข้"]);
    expect(rows.every(row => !row.choice)).toBe(true);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it.each(["; ", ". "])("keeps the measured recipient of each trailing reason across %j", separator => {
  const right = "instill 1 drop in the right eye every morning when in pain";
  const left = "instill 2 drops in the left eye every evening when feverish";
  for (const view of views(right + separator + left)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows.map(a => [
      a.amounts?.[0]?.quantity?.value, a.target?.coding?.[0]?.code, a.schedule?.recurrence?.anchors,
      a.syntax?.prn?.reason?.text
    ])).toEqual([[1, "1290032005", ["MORN"], "in pain"], [2, "1290031003", ["EVE"], "fever"]]);
    expect(rows.every(a => !a.choice)).toBe(true);
  }
});
