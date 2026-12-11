import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalCourse } from "../src";

const from = "2026-01-02T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 2 };
const configured = { ACM: "07:15", ACV: "18:30" };
const firstTwo = (time: string) => ["2026-01-02T" + time + ":00+00:00", "2026-01-03T" + time + ":00+00:00"];

it.each([
  ["Apply 1 g cream BID before breakfast", "07:30", "07:15"],
  ["Take 1 tablet twice daily before breakfast", "07:30", "07:15"],
  ["Apply 1 g cream BID. Avoid skin contact until dry, before breakfast", "07:30", "07:15"],
  ["Apply 1 g cream BID. Avoid skin contact until dry, at 08:00", "08:00", "08:00"]
])("shows the known time without reporting a complete twice-daily total for %s", (source, plain, clinic) => {
  const p = parseSig(source);
  for (const v of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const before = JSON.stringify(v);
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.frequency).toBe(2);
    for (const eventClock of [undefined, configured]) {
      const opts = { ...q, eventClock };
      expect(nextDueDoses(v, opts)).toEqual(firstTwo(eventClock ? clinic : plain));
      expect(() => calculateTotalUnits({ ...opts, dosage: v })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
    expect(JSON.stringify(v)).toBe(before);
  }
});

function views(anchors: EventTiming[], asNeeded: boolean, offset?: number, countMax?: number) {
  const c: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded,
    schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, anchors, offset, countMax } }
  }] }] };
  const p = projectCanonicalCourse(c);
  return [c, structuredClone(p.fhir), structuredClone(p.fhirNext)];
}

it.each([false, true])("distinguishes missing, coincident and offset positions for asNeeded=%s", asNeeded => {
  const acm = EventTiming["Before Breakfast"], acv = EventTiming["Before Dinner"];
  for (const v of views([acm], asNeeded, 30)) {
    const opts = { ...q, eventClock: { CM: "08:00" } };
    expect(nextDueDoses(v, opts)).toEqual(firstTwo("07:30"));
    expect(() => calculateTotalUnits({ ...opts, dosage: v })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
  for (const v of views([acm, acv], asNeeded)) {
    const quantityKind = asNeeded ? "maximum" : "scheduled";
    expect(calculateTotalUnits({ ...q, dosage: v, eventClock: configured })).toMatchObject({ totalUnits: 4, quantityKind });
    const opts = { ...q, eventClock: { ACM: "08:00", ACV: "08:00" } };
    const hits = nextDueDosesDetailed(v, opts);
    expect(hits.map(d => d.time)).toEqual(firstTwo("08:00"));
    expect(hits[0].origins).toHaveLength(2);
    expect(calculateTotalUnits({ ...opts, dosage: v })).toMatchObject({ totalUnits: 2, quantityKind });
  }
});
