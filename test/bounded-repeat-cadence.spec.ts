import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 12, durationValue: 4, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = options === undefined ? parseSig(source) : parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

function bounded(source: string, limit: { count: number } | { countMax: number }, terminal = false) {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, rest] = c.stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.asNeeded).toBeFalsy();
    expect(rest.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", ...limit });
    expect(rest.amounts?.[0].quantity?.value).toBe(1);
    if (terminal) expect(rest.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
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

it.each([
  "every 6 hours for 2 doses then stop",
  "for 2 doses every 6 hours; then stop",
  "2 more doses q6h and stop",
  "up to 2 doses q6h then stop"
])("retains the occurrence bound and terminal action in %s", tail => {
  const source = "Take 1 tablet now, then repeat " + tail;
  bounded(source, tail.startsWith("up to") ? { countMax: 2 } : { count: 2 }, true);
});

it.each([
  "Take 1 tablet now, then repeat for 3 doses every 6 hours then stop",
  "Instill 1 drop in the right eye now, then repeat for 3 doses every 6 hours then stop",
  "กิน 1 เม็ดทันที, กินซ้ำ ทุก 6 ชั่วโมง จำนวน 3 ครั้ง แล้วหยุดยา"
])("keeps the immediate administration outside the three repeats in %s", source => {
  for (const dosage of views(source)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const [initial, rest] = c.stages.map(s => s.administrations[0]);
    expect(initial.schedule?.recurrence?.period).toBeUndefined();
    expect(initial.syntax?.instructionGraph).toBeUndefined();
    expect(rest.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", count: 3 });
    expect(rest.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
    expect(rest.target).toEqual(initial.target);
    expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16))).toEqual(["01T00:00", "01T06:00", "01T12:00", "01T18:00"]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});

it("keeps a postposed condition on the following directive of a registered Repeat", () => {
  const options = { instructionActionMap: { retake: { code: "redo", display: "Retake", procedural: true,
    semanticClass: "repeat", realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, then retake for 3 doses every 6 hours then stop if dizzy", options)) {
    const [initial, rest] = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
    expect(initial.asNeeded).toBeFalsy();
    expect(rest.asNeeded).toBeFalsy();
    const graph = rest.syntax?.instructionGraph;
    expect(graph?.actions.map(a => a.predicate.semanticClass)).toEqual(["stop"]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0, condition: { text: "dizzy" } });
    expect(nextDueDoses(dosage, query)).toHaveLength(4);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});

it("retains a guarded repeat as a dependent instruction even before a terminal directive", () => {
  for (const dosage of views("Take 1 tablet now, then repeat every 6 hours for 2 doses PRN then stop")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1]);
    const dose = c.stages[0].administrations[0];
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.syntax?.instructionGraph?.actions.map(a => a.predicate.semanticClass)).toEqual(["repeat", "stop"]);
    expect(nextDueDoses(dosage, query)).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("closes the bounded course before a prohibition on further repetition", () => {
  for (const dosage of views("Take 1 tablet now, then repeat up to 3 doses q6h then do not repeat")) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const rest = c.stages[1].administrations[0];
    expect(rest.schedule?.recurrence).toMatchObject({ countMax: 3, period: 6, periodUnit: "h" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not repeat/i);
    expect(nextDueDoses(dosage, query)).toHaveLength(4);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});
