import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "07:30", EVE: "18:30" } };

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

it.each([
  ["Use 3 mL morning and evening, shake before use, pour into the palm, then wash the arm and rinse with saline.",
    "the palm", "the arm", "rinse", "saline"],
  ["ใช้ 3 มล. เช้าเย็น, เขย่าขวดก่อนใช้, เทลงฝ่ามือ, ล้างมือและล้างหน้า.",
    "ฝ่ามือ", "มือ", "wash", "หน้า"]
])("keeps the transfer and local cleansing arguments on one timed dose in %s", (source, destination, site, last, object) => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: 3, unit: "mL" } }]);
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "wash", last]);
    expect(actions?.[0].args.find(a => a.role === "activity")?.relation).toBe("before");
    expect(actions?.[1].args).toMatchObject([{ role: "destination", text: destination }]);
    expect(actions?.[2].args).toMatchObject([{ role: "site", text: site }]);
    expect(actions?.[3].args[0].text).toBe(object);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T07:30:00+00:00", "2027-01-04T18:30:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 42, unit: "mL" });
  }
});

it("does not give the tablet a topical route or the washing procedure a dose", () => {
  const source = "Take 1 tablet in the morning, shake before use, pour into the palm, then wash the arm and rinse with water.";
  for (const input of views(source)) {
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.target?.text)).toEqual([undefined, "arm"]);
    expect(rows[0].route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
    expect(rows[1].route?.coding).toContainEqual(expect.objectContaining({ code: "6064005" }));
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[1].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "rinse"]);
    const [wash, rinse] = rows[1].syntax!.instructionGraph!.actions;
    expect(wash.args).toContainEqual(expect.objectContaining({ role: "site", text: "the arm" }));
    expect(rinse.args).toContainEqual(expect.objectContaining({ role: "substance", text: "water" }));
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("leaves separately addressed sites undosed after a measured preparation", () => {
  for (const input of views("Use 2 mL morning and evening, shake before use, apply to arm, wash hands.")) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.target?.text)).toEqual([undefined, "arm", "hands"]);
    expect(rows.map(r => r.amounts?.length ?? 0)).toEqual([1, 0, 0]);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "mL" } }]);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "activity", relation: "before" }]);
  }
});
