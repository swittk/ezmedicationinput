import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  from: start, orderedAt: start, timeZone: "UTC", limit: 1,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
  durationValue: 2, durationUnit: FhirPeriodUnit.Day
};
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 3 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด ถ้าเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง วันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ"
])("keeps the Monday restriction independent of the next prohibition in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    const target = row.conditionTarget;
    expect(target).toBeDefined();
    // A guard on the second command cannot lift the first command's weekday.
    expect(target?.condition && target.members?.length).toBeFalsy();
    if (target?.condition) {
      // Unallocated warnings must refuse all three queries consistently.
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(order, query)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(order, query)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(unresolved);
    } else {
      expect(target).toMatchObject({ excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"], dose: { value: 1 } });
      expect(nextDueDoses(order, query)).toEqual(["2027-01-05T08:00:00+00:00"]);
      expect(nextDueDosesDetailed(order, query)[0].time).toBe("2027-01-05T08:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(1);
    }
  }
});

it.each([
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "Take 1 tablet daily. Do not take 1 tablet daily on Mondays at 8 am. If dizzy, do not take 2 tablets.",
  "Take 1 tablet daily. Do not take 1 tablet daily at 08:00 on Mondays. If dizzy, do not take 2 tablets.",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น.. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. หรือ ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "Take 1 tablet daily. Do not take 1 tablet daily on Mondays at 08:00 or Do not take 2 tablets if dizzy.",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 แคปซูล หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. แล้ว ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ"
])("binds the first weekday even when a later warning introduces a separate dose in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.conditionTarget).toMatchObject({
      excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"], dose: { value: 1, unit: "tab" }
    });
    expect(row.conditionTarget?.condition).toBeUndefined();
    for (const at of ["07:00", "08:00"]) {
      const options = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [at] } } };
      const held = at === "08:00";
      const first = held ? "2027-01-05T08:00:00+00:00" : "2027-01-04T07:00:00+00:00";
      expect(nextDueDoses(order, options)).toEqual([first]);
      expect(nextDueDosesDetailed(order, options)[0].time).toBe(first);
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(held ? 1 : 2);
    }
  }
});

it.each([
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา ๐๘:๐๐ น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา 08:00น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา 8 น. ห้ามรับประทาน 2 เม็ด หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา 08:00 น."
])("retains a measured weekday and its complete terminal clock in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.conditionTarget).toMatchObject({
      excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"], dose: { value: 1, unit: "tab" }
    });
    expect(row.conditionTarget?.condition).toBeUndefined();
    for (const at of ["07:00", "08:00"]) {
      const options = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [at] } } };
      const held = at === "08:00";
      const first = held ? "2027-01-05T08:00:00+00:00" : "2027-01-04T07:00:00+00:00";
      expect(nextDueDoses(order, options)).toEqual([first]);
      expect(nextDueDosesDetailed(order, options)[0].time).toBe(first);
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(held ? 1 : 2);
    }
  }
});

it("keeps the separate evening dose after the prohibited weekday clock", () => {
  const p = parseSig("รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด ทุกวันจันทร์ เวลา 08:00 น. ให้กิน 2 เม็ดตอนเย็น");
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const options = { ...query, limit: 3, eventClock: { EVE: "18:00" } };
    const times = ["2027-01-04T18:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-05T18:00:00+00:00"];
    expect(nextDueDoses(order, options)).toEqual(times);
    expect(nextDueDosesDetailed(order, options).map(dose => dose.time)).toEqual(times);
    expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(5);
    expect(calculateTotalUnits({ ...options, durationValue: 7, dosage: order }).totalUnits).toBe(20);
  }
});
