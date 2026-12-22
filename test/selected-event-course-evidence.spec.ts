import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const configured: ParseOptions = { instructionConceptMap: { "light breakfast": {
  role: AdviceArgumentRole.MealState, code: "light-breakfast", display: "light breakfast"
} } };
const phrase = "30 minutes or 1 hour before a light breakfast";
const treatment = "Take 1 tablet " + phrase + " for 7 days";
const cap = "Take 2 capsules at 12:00";
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", limit: 2,
  durationValue: 8, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC", eventClock: { CM: "08:00" } };
function views(text: string, options?: ParseOptions) {
  const r = parseSig(text, options);
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return [copy(r.meta.canonical.course!), copy(r.fhir), copy(r.fhirNext), copy(toFhirR5Dosages(r.fhirNext))] as const;
}

function administrations(c: ReturnType<typeof importCanonicalCourse>) {
  const rows: typeof c.stages[number]["administrations"] = [];
  for (const stage of c.stages) rows.push(...stage.administrations);
  return rows;
}

it.each(["", "daily "])("keeps an independently governed provisional course once, cadence=%s", cadence => {
  const text = "Take 1 tablet " + cadence + phrase + " for 7 days.";
  for (const v of views(text, configured)) {
    const c = importCanonicalCourse(v), rows = administrations(c);
    expect(c.instruction).toBe(text);
    expect(rows).toHaveLength(1);
    const a = rows[0];
    expect(a.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(a.schedule).toBeUndefined();
    expect(a.provisionalSchedule?.recurrence?.courseLength?.value).toBe(7);
    expect(a.provisionalSchedule?.recurrence?.frequency).toBe(cadence ? 1 : undefined);
    expect(a.choice).toBeUndefined();
    expect(nextDueDosesDetailed(v, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: v, ...query })).toThrow();
    const en = formatSig(v, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
    expect(en.split("for 7 days")).toHaveLength(2);
    expect(en.split(phrase)).toHaveLength(2);
  }
});

it.each([false, true])("leaves an independent measured noon capsule executable, first=%s", first => {
  const text = (first ? [cap, treatment] : [treatment, cap]).join(". ") + ".";
  for (const v of views(text, configured)) {
    const c = importCanonicalCourse(v), rows = administrations(c);
    expect(c.instruction).toBe(text);
    expect(rows.map(a => a.amounts?.[0].quantity?.value)).toEqual(first ? [2,1] : [1,2]);
    expect(rows[first ? 1 : 0].provisionalSchedule?.recurrence?.courseLength?.value).toBe(7);
    expect(rows[first ? 0 : 1].provisionalSchedule).toBeUndefined();
    expect(nextDueDosesDetailed(v, query).map(d => [d.time.slice(8,16), d.administration.amounts?.[0].quantity?.unit]))
      .toEqual([["01T12:00","cap"],["02T12:00","cap"]]);
    expect(() => calculateTotalUnits({ dosage: v, ...query })).toThrow();
  }
});

it.each(["for the next 7 days", "for 7 to 10 days", "for at least 7 days"])(
  "retains the actual qualified treatment phrase once without computing an unlicensed meal: %s", bound => {
    const text = "Take 1 tablet " + phrase + " " + bound + ".";
    for (const v of views(text, configured)) {
      const en = formatSig(v, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(importCanonicalCourse(v).instruction).toBe(text);
      expect(en.split(phrase)).toHaveLength(2);
      expect(en.split(bound)).toHaveLength(2);
      expect(nextDueDosesDetailed(v, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: v, ...query })).toThrow();
    }
  });
