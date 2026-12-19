import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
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
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.longText).toMatch(/dizz(?:y|iness)|เวียนศีรษะ/i);
  const graph = p.meta.canonical.clauses[0].instructionGraph!;
  const link = graph.relations?.find(r => r.kind === "if");
  expect(link).toMatchObject({ targetBindingComplete: true, condition: { normalized: "Dizziness" } });
  expect(graph.actions[link!.toActionIndex!].args).toContainEqual(expect.objectContaining({
    role: "amount", quantity: expect.objectContaining({ value: 2 })
  }));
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

it.each([
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. หากเวียนศีรษะ รับประทาน 2 เม็ด เวลา 10:00 น.",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. หากเวียนศีรษะ รับประทาน 2 เม็ด เวลา 10:00",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. รับประทาน 2 เม็ด เวลา 10:00 น.",
  "Take 1 tablet daily. Do not take 1 tablet daily on Mondays at 08:00 น. If dizzy, take 2 tablets at 10:00."
])("assigns the terminal weekday clock only to the preceding warning in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(order).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].conditionTarget).toMatchObject({
      excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"], dose: { value: 1, unit: "tab" }
    });
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["10:00:00"]);
    const options = { ...query, limit: 3 };
    const times = ["2027-01-04T10:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-05T10:00:00+00:00"];
    expect(nextDueDoses(order, options)).toEqual(times);
    expect(nextDueDosesDetailed(order, options).map(x => x.time)).toEqual(times);
    expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(5);
    expect(calculateTotalUnits({ ...options, durationValue: 7, dosage: order }).totalUnits).toBe(20);
  }
});

it.each([
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. รับประทาน 2 เม็ด เวลา 10:00 น. หากเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. รับประทาน 2 เม็ด เวลา 10:00 น. ถ้าเวียนศีรษะ",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. รับประทาน 2 เม็ด เวลา ๑๐:๐๐ น. หากเวียนศีรษะ"
])("keeps a terminal dizziness indication on the timed tablet in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const [first, second] = importCanonicalCourse(order).stages[0].administrations;
    expect(first.conditionTarget).toMatchObject({ excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"] });
    expect(first.asNeeded).not.toBe(true);
    expect(second.asNeeded).toBe(true);
    expect(second.schedule?.recurrence?.clocks).toEqual(["10:00:00"]);
    const options = { ...query, limit: 3 };
    const times = ["2027-01-04T10:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-05T10:00:00+00:00"];
    expect(nextDueDoses(order, options)).toEqual(times);
    expect(nextDueDosesDetailed(order, options).map(x => x.time)).toEqual(times);
    expect(calculateTotalUnits({ ...options, durationValue: 7, dosage: order }).totalUnits).toBe(20);
  }
});

it.each([
  "รับประทาน 2 เม็ด เวลา 10:00 น. หาก SBP < 100",
  "Take 2 tablets at 10:00 น. if SBP < 100."
])("applies the explicit threshold on the dose ending in a marked clock in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 100 });
    for (const sbp of [99, 100]) {
      const options = { ...query, evaluateCondition: () => evaluateMedicationCondition(row.predicate!, { sbp }) };
      expect(nextDueDoses(order, options)).toEqual(sbp < 100 ? ["2027-01-04T10:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...options, dosage: order }).totalUnits).toBe(sbp < 100 ? 4 : 0);
    }
  }
});

it.each([
  ["รับประทาน 2 เม็ด เวลา 10:00 น. หากเวียนศีรษะ ห้ามขับรถ", true],
  ["รับประทาน 2 เม็ด เวลา 10:00 น. หากเวียนศีรษะ โทรหาแพทย์", false],
  ["Take 2 tablets at 10:00 น. if dizzy, do not drive.", true]
] as const)("leaves the timed tablet unguarded when the condition selects a later directive in %s", (text, signed) => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(2);
    if (signed) {
      expect(p.meta.leftoverText).toBeFalsy();
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([["drive", "negate"]]);
      expect(graph?.relations?.map(link => [link.kind, link.toActionIndex, link.condition?.normalized]))
        .toEqual([["if", 0, "Dizziness"]]);
    }
    expect(row.asNeeded).not.toBe(true);
    expect(row.predicate).toBeUndefined();
    expect(row.schedule?.recurrence?.clocks).toEqual(["10:00:00"]);
    expect(nextDueDoses(order, query)).toEqual(["2027-01-04T10:00:00+00:00"]);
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

it.each([
  "Take 1 tablet at 8 am daily. Do not take 1 tablet daily at 8 am on Mondays.",
  "Take 1 tablet at 8 am daily. Do not take 1 tablet daily on Mondays at 8 am.",
  "Take 1 tablet at 8 am daily. Do not take 1 tablet at 8 am on Mondays.",
  "Take 1 tablet at 8 am daily. Do not take 1 tablet daily at 8 am on Mondays. Call your doctor."
])("retains the explicit dose clock without a deferred allocation in %s", text => {
  const p = parseSig(text);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.conditionAllocationUnresolved).not.toBe(true);
    expect(row.conditionTarget?.allocationUnresolved).not.toBe(true);
    expect(row.syntax?.warnings?.some(w => w.includes("Unresolved medication-condition target"))).not.toBe(true);
    const options = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"] } } };
    const first = "2027-01-05T08:00:00+00:00";
    expect(nextDueDoses(order, options)).toEqual([first]);
    expect(nextDueDosesDetailed(order, options)[0].time).toBe(first);
    expect(calculateTotalUnits({ ...options, durationValue: 7, dosage: order }).totalUnits).toBe(6);
  }
});
