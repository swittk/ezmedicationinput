import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15", HS: "22:00" }
};
function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v)) as typeof v);
}
function selected(dosage: ReturnType<typeof forms>[number]) {
  const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
  expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["thu"]]);
  expect(new Set(members.map(m => m.choice?.groupId)).size).toBe(1);
  expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(2);
  for (const read of [
    () => nextDueDoses(dosage, week), () => nextDueDosesDetailed(dosage, week),
    () => calculateTotalUnits({ ...week, dosage })
  ]) expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  return members.map(m => ({ ...week, alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId } }));
}

it("keeps both weekdays on the actual measured action even without a separate preposition", () => {
  for (const source of ["รับประทาน 1 เม็ด วันจันทร์หรือวันพฤหัสบดี", "รับประทาน 1 เม็ด ทุกวันจันทร์หรือวันพฤหัสบดี",
    "Take 1 tablet Monday or Thursday", "Take 1 tablet on Monday or Thursday"]) {
    for (const dosage of forms(source)) {
      const options = selected(dosage);
      expect(options.map(o => calculateTotalUnits({ ...o, dosage }).totalUnits)).toEqual([1, 1]);
      expect(options.map(o => nextDueDoses(dosage, o)[0].slice(0, 10))).toEqual(["2027-01-04", "2027-01-07"]);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/วันจันทร์.*หรือ.*วันพฤหัสบดี/u);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/Monday.* or .*Thursday/u);
    }
  }
});

it("assigns the Thai conditional hold of both doses to the named weekday only", () => {
  const lead = "รับประทาน 1 เม็ด ตอนเช้าและก่อนนอน วันจันทร์หรือวันพฤหัสบดี งดยาทั้งสองมื้อ";
  for (const [index, day] of ["วันจันทร์", "วันพฤหัสบดี"].entries()) {
    for (const dosage of forms(lead + day + "ถ้าเวียนศีรษะ")) {
      const before = structuredClone(dosage);
      const options = selected(dosage);
      for (const [branch, o] of options.entries()) for (const enabled of [false, true]) {
        const calls: string[] = [];
        const opts = { ...o, evaluateCondition: () => { calls.push(day); return enabled; } };
        const total = calculateTotalUnits({ ...opts, dosage });
        expect(total.totalUnits).toBe(branch === index && !enabled ? 0 : 2);
        expect(calls).toHaveLength(branch === index ? 2 : 0);
        const expected = branch === index && !enabled ? [] : ["07:15", "22:00"];
        const details = nextDueDosesDetailed(dosage, opts).filter(row => row.time < "2027-01-11");
        expect(details.map(row => row.time.slice(11, 16))).toEqual(expected);
        expect(details.map(row => row.time)).toEqual(nextDueDoses(dosage, opts).filter(t => t < "2027-01-11"));
      }
      expect(dosage).toStrictEqual(before);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เวียนศีรษะ");
    }
  }
});

it("keeps the inclusive Thai weekday list and independently authored unequal doses", () => {
  for (const dosage of forms("รับประทาน 1 เม็ด ตอนเช้าและก่อนนอน วันจันทร์และวันพฤหัสบดี")) {
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(4);
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].choice).toBeUndefined();
  }
  for (const dosage of forms("รับประทาน 1 เม็ด วันจันทร์ หรือ 2 เม็ด วันพฤหัสบดี")) {
    expect(selected(dosage).map(o => calculateTotalUnits({ ...o, dosage }).totalUnits)).toEqual([1, 2]);
  }
});

it("distinguishes the Thai weekday relation from an authored nasal route", () => {
  for (const [source, expected] of [
    ["รับประทาน 1 เม็ด ในวันจันทร์ หรือ 2 เม็ด ในวันพุธ", ["26643006", "26643006"]],
    ["2 เม็ด เวลา 12:00 น. ในวันพุธ", [undefined]],
    ["1 spray IN ในวันพุธ", ["46713006"]]
  ] as const) {
    for (const dosage of forms(source)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(rows.map(m => m.route?.coding?.[0]?.code)).toEqual(expected);
    }
  }
});
