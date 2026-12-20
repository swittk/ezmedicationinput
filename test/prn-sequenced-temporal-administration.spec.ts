import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const coding = { system: "urn:clinic:findings", code: "SS" };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function views(parsed: ReturnType<typeof parseSig>) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}

it.each([
  ["if dizzy", "at 09:00", { clocks: ["09:00:00"] }, "404640003"],
  ["if dizzy", "after dinner", { anchors: ["PCV"] }, "404640003"],
  ["as needed", "on Monday", { dayOfWeek: ["mon"] }, undefined],
  ["if needed", "in the morning", { anchors: ["MORN"] }, undefined],
  ["as needed", "now", { anchors: ["IMD"] }, undefined]
] as const)("keeps %s on its own dose before a sequenced %s dose", (indication, time, schedule, code) => {
  const parsed = parseSig(`Take 1 tablet ${indication} then ${time} inject 2 mL.`);
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason?.coding?.code).toBe(code);
    if (!code) expect(rows[0].syntax?.prn?.reason).toBeUndefined();
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[1].asNeeded).toBeFalsy();
    expect(rows[1].schedule?.recurrence).toMatchObject(schedule);
  }
});

it.each(["stiff then sore", "needed"])("preserves the provider's indication %j at the boundary", finding => {
  const parsed = parseSig(`Take 1 tablet if ${finding} then at 09:00 inject 2 mL.`,
    { prnReasonMap: { [finding]: { text: finding, coding } } });
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].syntax?.prn?.reason?.coding).toMatchObject(coding);
    expect(rows[1].asNeeded).toBeFalsy();
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
  }
});
