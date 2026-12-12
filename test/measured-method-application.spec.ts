import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it.each([
  ["ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ทาที่แขน แล้วล้างออกด้วยน้ำสะอาด", "แขน", "scheduled"],
  ["Use 2 mL morning and evening เขย่าขวดก่อนใช้ ทาที่แขน แล้วล้างออกด้วยน้ำสะอาด", "แขน", "scheduled"],
  ["ใช้ 1-2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ ถูให้เกิดฟอง ทาที่แผล แล้วล้างออกด้วยน้ำสะอาด", "แผล", "maximum"]
])("retains the measured use and the subsequent located application in %s", (source, site, quantityKind) => {
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts[0]).toMatchObject(quantityKind === "scheduled" ? { quantity: { value: 2, unit: "mL" } }
      : { range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } });
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(quantityKind === "scheduled"
      ? ["shake", "apply", "rinse"] : ["shake", "pour", "rub", "apply", "rinse"]);
    const arg = actions[actions.length - 2].args[0];
    expect(arg).toMatchObject({ role: "site", text: site });
    expect(source.slice(arg.span!.start, arg.span!.end)).toBe(site);
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 28, unit: "mL", quantityKind });
  }
});

it("preserves a separately measured application with its own timing", () => {
  for (const input of views("Use 2 mL each morning. Apply 3 mL to the wound every evening.")) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members.map(m => [m.amounts[0].quantity?.value, m.schedule?.recurrence?.anchors]))
      .toEqual([[2, ["MORN"]], [3, ["EVE"]]]);
  }
});

it("keeps a later frequency off the earlier timed amount", () => {
  for (const input of views("ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ทาที่แขนวันละ 3 ครั้ง")) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    const repeated = members.find(m => m.schedule?.recurrence?.frequency === 3);
    expect(repeated).toBeDefined();
    expect(repeated?.amounts?.[0]?.quantity?.value).not.toBe(2);
    expect(repeated?.schedule?.recurrence?.anchors).toBeUndefined();
  }
});
