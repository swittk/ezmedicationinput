import { expect, it } from "vitest";
import { calculateTotalUnits, FhirDayOfWeek, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, type FhirDosage, type FhirR6DosageInstruction } from "../src";

const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC" };
const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

function forms(row: FhirDosage) {
  const details: FhirR6DosageInstruction = { step: [{ component: [row] }] };
  return [row, details, importCanonicalCourse(row)];
}

it.each([
  ["QD", 1, system, 0],
  ["BID", 2, system, 1],
  ["Q6H", 1, system, 1],
  ["QD", 1, "https://clinic.example/local", 1]
] as const)("checks a partial repeat against actual use for %s %i in %s", (code, frequency, system, remaining) => {
  const instant = "2027-01-04T20:00:00Z", due = [instant.replace("Z", "+00:00")];
  for (const dosage of forms({ ...tablet, asNeeded: true, timing: {
    code: { coding: [{ code, system }] }, repeat: { frequency }, event: [instant] }
  })) {
    for (const recorded of [false, true]) {
      const options = { ...query, from: "2027-01-04T12:00:00Z",
        priorDoseTimes: recorded ? ["2027-01-04T08:00:00Z"] : undefined };
      const expected = recorded && !remaining ? [] : due;
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, options).map(x => x.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 12, durationUnit: FhirPeriodUnit.Hour })
        .totalUnits).toBe(expected.length);
    }
  }
});

it.each([undefined, 1, 2])("keeps the two-week reminder positions and preview together at frequency %s", frequency => {
  const input: FhirDosage = { ...tablet, timing: { repeat: { period: 2, periodUnit: FhirPeriodUnit.Week,
    dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["08:00:00", "20:00:00"],
    ...(frequency === undefined ? {} : { frequency }) } } };
  const positions = ["04T08", "04T20"].slice(0, frequency ?? 1);
  const expected = [...positions, "18T08"].map(part => "2027-01-" + part + ":00:00+00:00");
  for (const dosage of forms(input)) {
    const options = { ...query, limit: expected.length };
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/Monday.*Thursday/);
    expect(/Monday or Thursday/i.test(en)).toBe((frequency ?? 1) === 1);
    expect(/จันทร์.*หรือ.*พฤหัส/.test(th)).toBe((frequency ?? 1) === 1);
    if (frequency === 2) {
      expect(en).toContain("twice in total every 2 weeks at 8:00 am, 8:00 pm on eligible days (Monday and Thursday)");
      expect(th).toContain("รวม 2 ครั้ง ทุก 2 สัปดาห์ เวลา 08:00, 20:00 ในวันที่ให้ยาได้ (วันจันทร์ และ วันพฤหัสบดี)");
    }
    if (frequency === undefined) {
      expect(en).not.toMatch(/once/i);
      expect(th).not.toContain("1 ครั้ง");
    }
    expect(en).toMatch(/8:00 am.*8:00 pm/i);
    expect(/8:00 am or 8:00 pm/i.test(en)).toBe((frequency ?? 1) === 1);
    expect(/08:00 หรือ 20:00/.test(th)).toBe((frequency ?? 1) === 1);
    expect(nextDueDoses(dosage, options)).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(expected);
    expect(calculateTotalUnits({ ...options, dosage, durationValue: 14, durationUnit: FhirPeriodUnit.Day })
      .totalUnits).toBe(positions.length);
  }
});

it.each([true, false])("limits an uncounted weekly day list to one when there is no second position (clock %s)", clock => {
  for (const dosage of forms({ ...tablet, timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Week,
    dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], ...(clock ? { timeOfDay: ["08:00:00"] } : {}) } } })) {
    const expected = ["2027-01-04", "2027-01-11"];
    const options = { ...query, limit: 2 };
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(nextDueDoses(dosage, options).map(t => t.slice(0, 10))).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, options).map(d => d.time.slice(0, 10))).toEqual(expected);
    expect(calculateTotalUnits({ ...options, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    expect(en).toMatch(/every 1 week/i);
    expect(th).toContain("ทุก 1 สัปดาห์");
    expect(en).toMatch(/Monday or Thursday/);
    expect(th).toMatch(/จันทร์.*หรือ.*พฤหัส/);
  }
});

it.each([true, false])("shares the implicit weekly allowance across both times with one weekday or none (%s)", day => {
  for (const dosage of forms({ ...tablet, timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Week,
    timeOfDay: ["08:00:00", "20:00:00"], ...(day ? { dayOfWeek: [FhirDayOfWeek.Monday] } : {}) } } })) {
    const options = { ...query, limit: 2 };
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/8:00 am or 8:00 pm/i);
    expect(th).toMatch(/08:00 หรือ 20:00/);
    expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...options, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  }
});

it.each(["surgery", "the second surgery"])("keeps the occurrence after prior to for %s", event => {
  const raw: FhirR6DosageInstruction = { step: [{
    start: { text: "2 days prior to " + event, contextCode: { text: "surgery" }, offsetDuration: { value: -2, unit: "d" } },
    component: [tablet]
  }] };
  for (const dosage of [raw, importCanonicalCourse(raw)]) {
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("2 days before " + event);
    expect(label.match(/surgery/gu)).toHaveLength(1);
  }
});

it.each([2, 4])("distinguishes a shared weekly allowance from all four required positions at count %i", frequency => {
  const input: FhirDosage = { ...tablet, timing: { repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Week,
    dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["08:00:00", "20:00:00"] } } };
  const expected = ["04T08", "04T20", "07T08", "07T20"].slice(0, frequency)
    .map(part => "2027-01-" + part + ":00:00+00:00");
  for (const dosage of forms(input)) {
    const en = formatSig(dosage, "long", { locale: "en" });
    const th = formatSig(dosage, "long", { locale: "th" });
    expect(en).toContain(frequency === 2 ? "twice in total each week" : "4 times weekly");
    expect(th).toContain(frequency === 2 ? "รวม 2 ครั้งต่อสัปดาห์" : "สัปดาห์ละ 4 ครั้ง");
    expect(en.includes("on eligible days")).toBe(frequency === 2);
    expect(th.includes("ในวันที่ให้ยาได้")).toBe(frequency === 2);
    expect(nextDueDoses(dosage, { ...query, limit: frequency })).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day })
      .totalUnits).toBe(frequency);
  }
});
