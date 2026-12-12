import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const original = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(original);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet every 6 hours if ", "vomiting more than 3 times a day"],
  ["Take 1 tablet every 6 hours if ", "vomiting ≥ 2 times per day"],
  ["Take 1 tablet every 6 hours if ", "vomiting at least 3 times per week"],
  ["Take 1 tablet every 6 hours if ", "vomiting 3 episodes per day"],
  ["Take 1 tablet every 6 hours if ", "seizures > 2 times a month"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่า 3 ครั้งต่อวัน"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียน ≥ 2 ครั้งต่อวัน"]
])("keeps the observation and medication periods separate in %s%s", (lead, reason) => {
  for (const dosage of views(lead + reason)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const m = c.stages[0].administrations[0];
    expect(m.asNeeded).toBe(true);
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(m.schedule?.recurrence?.courseLength).toBeUndefined();
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(reason);
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.asNeeded])).toEqual([
      ["00:00", true], ["06:00", true], ["12:00", true], ["18:00", true]
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
  }
});

it.each([
  ["Take 1 tablet every 6 hours if vomiting more than 3 times a day up to 3 doses", "vomiting more than 3 times a day"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน ไม่เกิน 3 ครั้ง", "อาเจียนมากกว่า 3 ครั้งต่อวัน"]
])("retains a separate administration maximum in %s", (source, reason) => {
  for (const dosage of views(source)) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(nextDueDosesDetailed(dosage, query)).toHaveLength(3);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
  }
});

it("closes the indication before the treatment course", () => {
  for (const dosage of views("Take 1 tablet every 6 hours if vomiting more than 3 times a day for 2 days")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("vomiting more than 3 times a day");
    const length = m.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(2);
    expect(length?.code ?? length?.unit).toBe("d");
    expect(calculateTotalUnits({ ...query, durationValue: 4, dosage }).totalUnits).toBe(8);
  }
});

it("preserves an independently headed medication interval", () => {
  for (const dosage of views("Take 1 tablet if vomiting more than 3 times every 6 hours")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("vomiting more than 3 times");
    expect(m.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it.each(["Koryl twice daily", "Koryl 3 times a day", "Koryl daily"])("preserves the registered extent of %s", text => {
  const reason = { text, coding: { system: "urn:test", code: "whole" } };
  for (const dosage of views("Take 2 tablets if " + text, { symptomMap: { [text]: reason } })) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason).toMatchObject(reason);
    expect(m.schedule?.recurrence?.period).toBeUndefined();
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("allows an unregistered time phrase to supply the schedule", () => {
  for (const dosage of views("Take 2 tablets if Koryl twice daily")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("Koryl");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});
