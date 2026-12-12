import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 12, durationValue: 4, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

function bounded(source: string, limit: { count: number } | { countMax: number }) {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, rest] = c.stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.asNeeded).toBeFalsy();
    expect(rest.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", ...limit });
    expect(rest.amounts?.[0].quantity?.value).toBe(1);
    expect(nextDueDoses(dosage, query).map(t => t.slice(11, 16))).toEqual(["00:00", "06:00", "12:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
  }
}

it("applies a leading occurrence count only to the later administrations", () => {
  bounded("Take 1 tablet now, then repeat for 2 doses every 6 hours", { count: 2 });
});

it("retains the initial dose outside a trailing occurrence count", () => {
  bounded("Take 1 tablet now, then repeat every 6 hours for 2 doses", { count: 2 });
});

it("distinguishes a trailing additional count from a second amount", () => {
  bounded("Take 1 tablet now and repeat q6h 2 more times", { count: 2 });
});

it("keeps an additional occurrence noun before compact cadence", () => {
  bounded("Take 1 tablet now; repeat 2 more doses q6h", { count: 2 });
});

it("restricts the upper bound to Repeat after a comma", () => {
  bounded("Take 1 tablet now, repeat up to 2 doses q6h", { countMax: 2 });
});

it("retains the eye recipient when the count precedes the interval", () => {
  for (const dosage of views("Instill 1 drop in the right eye now, then repeat for 2 doses every 6 hours")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations[0].target?.coding?.[0]?.code)).toEqual(["1290032005", "1290032005"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
  }
});

it("starts the two-day course on the first repeated dose", () => {
  for (const dosage of views("Take 1 tablet now, then repeat for 2 days every 6 hours")) {
    const due = nextDueDoses(dosage, query);
    expect(due).toHaveLength(9);
    expect(due[8].slice(0, 16)).toBe("2027-01-03T00:00");
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(9);
  }
});

it("preserves a prohibition without scheduling more doses", () => {
  for (const dosage of views("Take 1 tablet now, then do not repeat for 2 doses every 6 hours")) {
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not repeat/i);
  }
});
