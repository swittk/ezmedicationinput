import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 128,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" } };
const base = "Take 1 tablet morning and at bedtime for 7 days; ";
const members = (input: Parameters<typeof importCanonicalCourse>[0]) =>
  importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
function views(source: string) {
  const parsed = parseSig(source, { locale: "en" });
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhirNext))];
}
it.each(["on Monday and Wednesday, hold medication", "hold medication Monday and Wednesday"])(
  "preserves both authored weekdays under the same measured standing action: %s", warning => {
    const source = base + warning;
    for (const view of views(source)) {
      const measured = members(view).filter(row => row.amounts?.length);
      const due = nextDueDosesDetailed(view, query);
      expect(due).toHaveLength(10);
      expect(due.some(row => /2027-01-0[46]T/.test(row.time))).toBe(false);
      expect(measured.every(row => row.amounts?.[0]?.quantity?.value === 1)).toBe(true);
      expect(measured.some(row => row.syntax?.instructionGraph?.actions.some(action => action.sourceText === warning))).toBe(true);
      expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 10, unit: "tab" });
      expect(importCanonicalCourse(view).instruction).toBe(source);
    }
  });

it.each(["hold 08:00 or 20:00 on Monday", "hold your breath on Monday and Wednesday"])(
  "does not turn real advice or an authored choice into a definite exclusion: %s", warning => {
    const source = "Take 1 tablet at 08:00 and at 20:00 for 7 days; " + warning;
    for (const view of views(source)) {
      expect(nextDueDosesDetailed(view, query)).toHaveLength(14);
      expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
it("keeps independent measured owners apart over eight original Clock and weekday conjunctions", () => {
  const clocks = ["08:00", "12:00", "16:00", "20:00", "08:30", "12:30", "16:30", "20:30"];
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday"];
  const source = clocks.map((clock, i) => {
    const other = clocks[(i + 2) % clocks.length];
    return "Take " + (i + 1) + " tablets at " + clock + " and at " + other +
      " for 7 days; hold " + clock + " and " + other + " on " + days[i];
  }).join(". ") + ".";
  for (const view of views(source)) {
    const rows = members(view);
    const due = nextDueDosesDetailed(view, query);
    expect(rows).toHaveLength(8);
    for (let i = 0; i < clocks.length; i++) {
      const amount = i + 1;
      const excluded = "2027-01-" + String(4 + i % 7).padStart(2, "0");
      const own = due.filter(dose => dose.administration.amounts?.[0]?.quantity?.value === amount);
      expect(own).toHaveLength(12);
      expect(own.some(dose => dose.time.startsWith(excluded))).toBe(false);
      expect([...new Set(own.map(dose => dose.time.slice(11, 16)))].sort())
        .toEqual([clocks[i], clocks[(i + 2) % clocks.length]].sort());
    }
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 432, unit: "tab" });
  }
});

it.each(["negative DayPart", "literal Clock"])(
  "retains the preceding positive position and the selected grouped exclusion of the other position (%s)",
  kind => {
    const named = kind === "negative DayPart";
    const first = named ? base : "Take 1 tablet at 08:00 and at 20:00 for 7 days; ";
    const second = named ? "do not take the bedtime dose on Monday and Wednesday" : "hold at 20:00 on Monday and Wednesday";
    for (const view of views(first + second)) {
      const dose = nextDueDosesDetailed(view, query);
      expect(dose).toHaveLength(12);
      expect(dose.map(a => a.time).filter(t => /2027-01-0[46]T/.test(t)))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 12, unit: "tab" });
      const own = members(view).filter(a => a.syntax?.instructionGraph?.actions.some(g => g.sourceText === second));
      expect(own).toHaveLength(1);
      expect(own[0].schedule?.recurrence).toMatchObject(named ? { anchors: ["HS"] } : { clocks: ["20:00:00"] });
    }
  });

it("does not borrow the nearest standing Clock for an unmatched original withholding target", () => {
  const source = "Take 1 tablet at 08:00 and at 20:00 for 7 days; hold at 19:00 on Monday and Wednesday";
  for (const view of views(source)) {
    expect(nextDueDosesDetailed(view, query)).toHaveLength(14);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});
