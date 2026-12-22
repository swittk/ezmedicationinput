import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 20,
  durationValue: 9, durationUnit: FhirPeriodUnit.Day };
const initial = "Take 1 tablet now";
const observation = "monitor for bleeding every 6 hours for 3 days";
const medication = "take 2 tablets daily for 2 days";
const sequence = (...steps: string[]) => steps.join(", then ");
const regimen = sequence(initial, observation, "after 3 days " + medication);
function views(source: string) {
  const p = parseSig(source), fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const r6 = fresh(p.fhirNext);
  return [fresh(p.meta.canonical.course!), fresh(p.fhir), r6, fresh(toFhirR5Dosages(r6))];
}
const day = (date: number, hour: string, quantity: number) =>
  ["2027-01-" + (date < 10 ? "0" + date : String(date)) + "T" + hour + ":00+00:00", quantity];
const immediate = day(4, "00:00", 1);

describe("Authored delayed medication after same-phase observation", () => {
  it.each([
    [regimen, 3, 7],
    ["กิน 1 เม็ดทันที แล้วสังเกตอาการเลือดออกทุก 6 ชั่วโมงเป็นเวลา 3 วัน แล้วหลังจาก 3 วันกิน 2 เม็ดวันละครั้งเป็นเวลา 2 วัน", 3, 7],
    [sequence(initial, observation.replace("3 days", "2 days"), "after 5 days " + medication), 2, 9],
    [sequence(initial, observation, observation.replace("bleeding", "fever"), "after 3 days " + medication), 3, 7]
  ] as const)("uses the stated onset without dosing the observation: %s", (source, monitoredDays, first) => {
    for (const dosage of views(source)) {
      expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
        .toEqual([immediate, day(first, "09:00", 2), day(first + 1, "09:00", 2)]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toMatch(new RegExp("Observe.*for " + monitoredDays + " days every 6 hours", "i"));
      if (source.indexOf("fever") !== -1) expect(label).toMatch(/observe for fever/i);
    }
  });

  it.each([
    [sequence(initial, observation, medication), "observe for bleeding"],
    [regimen + ", unless dizzy", "unless dizzy"],
    [regimen + " do not", "do not"],
    [sequence(initial, observation, "after 3 days take 2 tablets you may daily for 2 days"), "you may"],
    [sequence(initial, observation, "after 3 days you may " + medication), "may take"],
    [sequence(initial, observation, "after 3 days " + medication + " if dizzy"), "dizziness"]
  ] as const)("does not infer an unconditional onset: %s", (source, retained) => {
    for (const dosage of views(source)) {
      expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
        .toEqual([immediate]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(retained);
    }
  });

  it("retains a civil month, rather than treating it as a fixed number of days", () => {
    for (const dosage of views(sequence(initial, observation, "in 1 month " + medication))) {
      const month = { ...query, durationValue: 45 };
      expect(nextDueDosesDetailed(dosage, month).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
        .toEqual([immediate, ["2027-02-04T09:00:00+00:00", 2], ["2027-02-05T09:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ ...month, dosage }).totalUnits).toBe(5);
    }
  });

  it("does not promote a later Immediate to the start of an earlier five-day treatment", () => {
    for (const dosage of views(sequence("Take 4 capsules daily for 5 days", regimen))) {
      expect(nextDueDosesDetailed(dosage, { ...query, limit: 5 }).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
        .toEqual([4, 5, 6, 7, 8].map(n => day(n, "09:00", 4)));
    }
  });
});
