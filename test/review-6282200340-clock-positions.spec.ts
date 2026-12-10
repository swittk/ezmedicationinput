import { describe, expect, it } from "vitest";
import {
  EventTiming as Q628Event, FhirPeriodUnit, calculateTotalUnits, formatSig,
  importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse,
  type FhirDosage
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6280349120 timing relations and registered wording", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("I09 separates an independent morning administration from the single evening clock", () => {
    for (const shared of [false, true]) {
      const clock = shared ? "08:00:00" : "18:00:00";
      const repeat = { ...day, frequency: shared ? 1 : 2, timeOfDay: [clock],
        ...(shared ? { when: [Q628Event.Morning] } : {}) };
      for (const input of forms({ ...tablet, timing: { repeat },
        additionalInstruction: [{ coding: [{ system, code: "73775008", display: "Morning" }] }] })) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: repeat.frequency, clocks: [clock] });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (shared) expect(en).toBe("Use 1 tablet once daily in the morning at 8:00 am.");
        else {
          once(en, "twice daily");
          once(en, "morning");
          once(en, "6:00 pm");
          expect(en).not.toMatch(/morning\s+at\s+6:00 pm/iu);
          expect(en).not.toContain("8:00 am");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("FULL6282200340 named daily clocks", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const bedtime = Q628Event["Before Sleep"];
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const dates = ["01", "02", "03", "04"];
  const times = (clock: string) => dates.map(date => `2027-01-${date}T${clock}:00+00:00`);
  const query = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    eventClock: { HS: "21:00", MORN: "08:00" }
  };
  const views = (row: FhirDosage) => {
    const wire = fresh([row]);
    const course = importCanonicalCourse(wire);
    const output = projectCanonicalCourse(course);
    return [wire, course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  const explicit = { ...tablet, timing: { repeat: { ...day, when: [bedtime], timeOfDay: ["22:00:00"] } } };
  it("executes a precise bedtime once despite an earlier clinic default", () => {
    for (const dosage of views(explicit)) {
      const before = structuredClone(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(times("22:00"));
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use 1 tablet once daily at bedtime at 10:00 pm.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00.");
      expect(dosage).toStrictEqual(before);
    }
  });

  it("retains both origins on one administration when bedtime clocks coincide", () => {
    for (const dosage of views(explicit)) {
      const due = nextDueDosesDetailed(dosage, { ...query, eventClock: { HS: "22:00" } });
      expect(due.map(item => item.time)).toEqual(times("22:00"));
      for (const item of due) expect(item.origins).toEqual([
        { kind: "anchor", code: bedtime }, { kind: "clock", clock: "22:00:00" }
      ]);
    }
  });

  it("uses the configured bedtime when no precise clock was supplied", () => {
    for (const dosage of views({ ...tablet, timing: { repeat: { ...day, when: [bedtime] } } })) {
      expect(nextDueDoses(dosage, query)).toEqual(times("21:00"));
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("keeps two independent morning and evening opportunities", () => {
    const repeat = { ...day, frequency: 2, when: [Q628Event.Morning], timeOfDay: ["18:00:00"] };
    for (const dosage of views({ ...tablet, timing: { repeat } })) {
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T18:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T18:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
    }
  });

  it("keeps the explicit clock in core and both primitive identities on fresh doses", () => {
    const repeat = { ...day, when: [bedtime], _when: [{ id: "hs" }],
      timeOfDay: ["22:45:00"], _timeOfDay: [{ id: "time" }] };
    const source = [{ ...tablet, timing: { repeat } }], before = structuredClone(source);
    const projection = projectCanonicalCourse(importCanonicalCourse(source));
    for (const timing of [fresh(projection.fhir[0].timing!), fresh(projection.fhirNext.step[0].component[0].timing!)]) {
      expect(timing.repeat?.when).toBeUndefined();
      expect(timing.repeat?.timeOfDay).toEqual(["22:45:00"]);
      expect(timing.repeat?._timeOfDay).toEqual([{ id: "time" }]);
      expect(timing.repeat?.extension).toContainEqual({
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-clock-qualifier",
        valueCode: bedtime, _valueCode: { id: "hs" }
      });
    }
    expect(source).toStrictEqual(before);
  });
});
