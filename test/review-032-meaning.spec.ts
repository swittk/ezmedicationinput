import { expect, it } from "vitest";
import { combineMultilingualDosages, hasUntranslatedText, calculateTotalUnits, EventTiming, compareDosages, formatSig, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  withPrimitiveTranslation, getBodySiteAdministrationTargetCount } from "../src";
const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
const system = "http://snomed.info/sct";
it("compares a translated treatment-start label without losing the clinical anchor", () => {
  const coding = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment" };
  const order = (translated: boolean) => ({ step: [{ component: [tablet], start: { contextCode: { coding: [
    translated ? { ...coding, _display: withPrimitiveTranslation(undefined, "th", "เริ่มการรักษา") } : coding
  ] } } }] });
  expect(compareDosages(order(true), order(false)).status).toBe("equivalent");
});
it("retains the inherited unit and the full upper endpoint", () => {
  const parsed = parseSig("Take 2 tablets daily for 3 days, then 1-2 and a half daily for 3 days");
  expect(parsed.meta.canonical.course!.stages[1].administrations[0].amounts[0].range)
    .toMatchObject({ low: { value: 1, unit: "tab" }, high: { value: 2.5, unit: "tab" } });
});
it("preserves the fraction beside a governed product strength", () => {
  expect(parseSig("Take half of the 5 mg tablet daily").meta.canonical.course!.stages[0].administrations[0].amounts[0].quantity)
    .toMatchObject({ value: 0.5, unit: "tab" });
});
it.each(["en", "th"])("retains qualified companion-only wording in %s", locale => {
  const method = "Insert high into the vagina", site = "lower conjunctival sac of the left eye";
  const options = { locale, realizationMode: "normalized" as const };
  expect(formatSig({ ...tablet, method: { coding: [{ system, code: "738993004",
    _display: withPrimitiveTranslation(undefined, "en", method) }] } }, "long", options)).toContain(method);
  expect(formatSig({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
    siteReference: { _display: withPrimitiveTranslation(undefined, "en", site) } }, "long", options)).toContain(site);
});
it("does not multiply a single selected site", () => {
  const display = "one of the soles";
  expect(getBodySiteAdministrationTargetCount({ text: display, coding: [{ system, code: "731075006", display }] })).not.toBe(2);
});
it.each([true, false])("shares a daily PRN ceiling before admitting either clock, reversed=%s", reversed => {
  const base = importCanonicalCourse(tablet).stages[0].administrations[0];
  const administrations = ["08:00:00", "20:00:00"].map((clock, i) => ({ ...base, asNeeded: true,
    schedule: { recurrence: { clocks: [clock], sharedCount: { groupId: "split", sameAdministration: true as const },
      ...(i ? { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } : {}) } } }));
  const from = "2027-01-01T00:00:00Z";
  expect(nextDueDoses({ kind: "course", stages: [{ administrations: reversed ? administrations.reverse() : administrations }] },
    { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
});
it("keeps an earlier precise appointment when the later date has no clock", () => {
  const course = { kind: "course" as const, stages: [
    { administrations: [{ kind: "administration" as const, amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, count: 2, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" as const } } } }] },
    { administrations: [{ kind: "administration" as const, amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { recurrence: { count: 2 }, explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05"] } }] }
  ] };
  const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
  expect(nextDueDoses(course, query)).toEqual(["2027-01-04T09:00:00+00:00"]);
  expect(calculateTotalUnits({ dosage: course, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
});
it("resolves a measured pre-breakfast offset on the selected spring-forward day", () => {
  const dosage = { ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
    timeOfDay: ["01:45:00"], when: [EventTiming["Before Breakfast"]], offset: 30 } } };
  const query = { from: "2027-03-14T05:00:00Z", orderedAt: "2027-03-14T05:00:00Z", limit: 1,
    timeZone: "America/New_York", eventClock: { CM: "03:15" } };
  expect(nextDueDoses(dosage, query)).toEqual(["2027-03-14T01:45:00-05:00"]);
  expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  const prior = "2027-03-13T05:00:00Z";
  expect(() => nextDueDoses(dosage, { ...query, from: prior, orderedAt: prior }))
    .toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
});
it("rejects an unmatched modifier on a provisional timing", () => {
  const wire = (guard: boolean) => ({ step: [{ component: [{ ...tablet,
    modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing", valueBoolean: true }],
    timing: { repeat: { timeOfDay: ["08:00:00"] },
      ...(guard ? { modifierExtension: [{ url: "urn:clinic:guard", valueBoolean: true }] } : {}) }
  }] }] });
  expect(combineMultilingualDosages({ en: wire(false), th: wire(true) }).ok).toBe(false);
  expect(combineMultilingualDosages({ en: wire(false), th: wire(false) }).ok).toBe(true);
});
it("preserves a technique under a governed generic route", () => {
  const route = { text: "via intravenous route", coding: [{ system, code: "47625008", display: "IV push" }] };
  expect(formatSig({ route, doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] },
    "long", { locale: "th", realizationMode: "normalized" })).toContain("IV push");
});
it("keeps complete missed-dose advice and reports independent qualifiers", () => {
  const label = "If a dose is missed, resume at the usual time the next day.";
  const advice = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
    code: "usual-regimen-time", _display: withPrimitiveTranslation(undefined, "en", label) }] };
  expect(formatSig({ ...tablet, additionalInstruction: [advice] }, "long",
    { locale: "th", realizationMode: "normalized" })).toContain(label);
  const shake = { system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling",
    code: "SBU", display: "Shake gently before use" };
  expect(hasUntranslatedText({ ...tablet, additionalInstruction: [{ coding: [shake] }] }, "th")).toBe(true);
});
it("keeps the shared offset choice and the entire alternating weekday list", () => {
  const choice = parseSig("Take 1 tablet 30 minutes or 1 hour before breakfast")
    .meta.canonical.course!.stages[0].administrations;
  expect(choice.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
  expect(choice[0].choice!.groupId).toEqual(choice[1].choice!.groupId);
  expect(choice[0].choice!.branchId).not.toEqual(choice[1].choice!.branchId);
  const order = parseSig("Give 5 mL. every other Monday and Thursday if temperature is over 38 C");
  expect(order.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence)
    .toMatchObject({ period: 2, periodUnit: "wk", dayOfWeek: ["mon", "thu"] });
});
