import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type MedicationCondition
} from "../src";

const from = "2027-01-04T00:00:00+07:00";
const query = {
  from, orderedAt: from, timeZone: "Asia/Bangkok", limit: 24,
  durationValue: 10, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" }
};

it("keeps the course duration and the conditional bedtime hold separate from measured doses", () => {
  const original = "รับประทาน 1 เม็ดตอนเช้า และ 2 เม็ดก่อนนอน 7 วัน ถ้าเวียนศีรษะให้งดยาก่อนนอน แล้วรับประทาน 1 เม็ดในวันถัดไป";
  const p = parseSig(original, { locale: "th" });
  expect(p.meta.canonical.clauses.map(c => c.dose?.value)).toEqual([1, 2, 1]);
  const [morning, bedtime, following] = p.meta.canonical.clauses;
  expect(morning.schedule).toMatchObject({ when: ["MORN"], duration: 7, durationUnit: "d" });
  expect(bedtime.schedule).toMatchObject({ when: ["HS"], duration: 7, durationUnit: "d" });
  expect(bedtime.instructionGraph?.relations).toContainEqual(expect.objectContaining({
    kind: "if", condition: expect.objectContaining({ normalized: "Dizziness" })
  }));
  expect(following.instructionGraph?.actions.some(x => x.predicate.lemma === "withhold-administration")).not.toBe(true);
  expect(following.schedule).toMatchObject({ phaseStartReference: "previous-phase-next-day", count: 1 });
  expect(following.leftovers).toEqual([]);
  for (const row of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const amounts: (number | undefined)[] = [];
    for (const stage of importCanonicalCourse(row).stages) for (const dose of stage.administrations) {
      for (const amount of dose.amounts ?? []) amounts.push(amount.quantity?.value);
    }
    expect(amounts).toEqual([1, 2, 1]);
    for (const dizzy of [true, false, undefined]) {
      const evaluateCondition = (condition: MedicationCondition) =>
        evaluateMedicationCondition(condition, dizzy === undefined ? {} : { "เวียนศีรษะ": dizzy });
      const options = { ...query, evaluateCondition };
      const visits = nextDueDosesDetailed(row, options);
      expect(visits).toHaveLength(dizzy === false ? 15 : 8);
      expect(visits[visits.length - 1]).toMatchObject({
        time: "2027-01-11T00:00:00+07:00", source: { stageIndex: 1 }
      });
      expect(visits.filter(v => v.time.includes("T22:00:"))).toHaveLength(dizzy === false ? 7 : 0);
      expect(calculateTotalUnits({ dosage: row, ...options })).toMatchObject({
        totalUnits: dizzy === false ? 22 : 8, unit: "tab"
      });
    }
  }
});

it("still permits a genuinely unitless quantity and a registered medication unit", () => {
  expect(parseSig("Take 7").meta.canonical.clauses[0]?.dose?.value).toBe(7);
  const p = parseSig("Take 7 doselets daily", { unitMap: { doselets: "tab" } });
  expect(p.meta.canonical.clauses[0]?.dose?.value).toBe(7);
  expect(p.meta.canonical.clauses[0]?.schedule?.frequency).toBe(1);
});

it("distinguishes a Thai next day relative to treatment from the day after a dated administration", () => {
  const single = parseSig("กิน 1 เม็ดในวันถัดไป เวลา 09:30", { locale: "th" });
  expect(single.meta.canonical.clauses[0].schedule).toMatchObject({
    phaseStartReference: "treatment-day-start", treatmentStartOffsetDays: 1, count: 1
  });
  const dated = parseSig("รับประทาน 1 เม็ด วันที่ 6 มกราคม 2570 เวลา 08:00 แล้วรับประทาน 2 เม็ดในวันถัดไป เวลา 09:30",
    { locale: "th" });
  for (const row of [single.meta.canonical.course!, single.fhirNext])
    expect(nextDueDoses(row, query)).toEqual(["2027-01-05T09:30:00+07:00"]);
  for (const row of [dated.meta.canonical.course!, toFhirR5Dosages(dated.fhir, dated.course), dated.fhirNext])
    expect(nextDueDoses(row, query)).toEqual(["2027-01-06T08:00:00+07:00", "2027-01-07T09:30:00+07:00"]);
});
