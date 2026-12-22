import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const en = "Take 1 tablet at 08:30 and take 2 tablets at 20:30 for 7 days";
const ec = ", then increase only the 16:00 dose to 3 tablets for 7 days";
const th = "รับประทาน 1 เม็ด เวลา 08:30 และรับประทาน 2 เม็ด เวลา 20:30 เป็นเวลา 7 วัน";
const tc = " จากนั้นเพิ่มเฉพาะมื้อ 16:00 เป็น 3 เม็ด เป็นเวลา 7 วัน";
const ed = ", then take 4 tablets on January 25, 2027 at 12:45";
const td = " จากนั้นรับประทาน 4 เม็ด วันที่ 25 มกราคม 2027 เวลา 12:45";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 90, durationValue: 28, durationUnit: FhirPeriodUnit.Day };
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v)) as typeof v);
}
function openings(through: number, evening: number) {
  const rows: [string, number][] = [];
  for (let day = through - 6; day <= through; day++) {
    const date = "2027-01-" + (day < 10 ? "0" : "") + day + "T";
    rows.push([date + "08:30", 1], [date + "20:30", evening]);
  }
  return rows;
}

describe("a separately measured administration after a clock-specific change", () => {
  it.each([
    ["English, own date", en + ec.replace("16:00", "20:30") + ed, true],
    ["English, independent subsequent sentence", en + ec.replace("16:00", "20:30") + ed.replace(", then take", ". Take"), true],
    ["Thai, own date", th + tc.replace("16:00", "20:30") + td, true],
    ["English, own two-day course", en + ec.replace("16:00", "20:30") + ", then take 4 tablets at 12:45 for 2 days", false],
    ["Thai, own two-day course", th + tc.replace("16:00", "20:30") + " จากนั้นรับประทาน 4 เม็ด เวลา 12:45 เป็นเวลา 2 วัน", false]
  ] as const)("keeps the untouched and changed clocks before the last dose: %s", (_label, source, dated) => {
    const expected = [...openings(10, 2), ...openings(17, 3), ...(dated ?
      [["2027-01-25T12:45", 4]] : [["2027-01-18T12:45", 4], ["2027-01-19T12:45", 4]])];
    for (const dosage of views(parseSig(source))) {
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(x => [x.time.slice(0, 16), x.administration.amounts?.[0]?.quantity?.value])).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: dated ? 53 : 57, unit: "tab" });
    }
  });

  it.each([
    ["English", en + ec + ed, "3 tablets", "12:45"],
    ["Thai", th + tc + td, "3 เม็ด", "12:45"],
    ["English, independent sentence", en + ec + ed.replace(", then take", ". Take"), "3 tablets", "12:45"],
    ["Thai, independent sentence", th + tc + td.replace(" จากนั้นรับประทาน", ". รับประทาน"), "3 เม็ด", "12:45"],
    ["later explicit 16:00 is not an earlier target", en + ec + ed.replace("12:45", "16:00"), "3 tablets", "16:00"]
  ] as const)("keeps the absent target editable and gives only the separately dated dose: %s", (_label, source, amount, clock) => {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toContain("16:00");
    expect(result.meta.leftoverText).toContain(amount);
    const expected = [...openings(10, 2), ["2027-01-25T" + clock, 4]];
    for (const dosage of views(result)) {
      expect(JSON.stringify(dosage)).toContain(amount);
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(x => [x.time.slice(0, 16), x.administration.amounts?.[0]?.quantity?.value])).toEqual(expected);
      // The former eight visits also totalled 25 tablets; supply alone misses this error.
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 25, unit: "tab" });
    }
  });

  it.each([
    ["English", en + ec + ", then take 4 tablets at 12:45 for 2 days", "tab", "12:45"],
    ["Thai", th + tc + " จากนั้นรับประทาน 4 เม็ด เวลา 12:45 เป็นเวลา 2 วัน", "tab", "12:45"],
    ["distinct product", en + ec + ", then take 4 capsules at 12:45 for 2 days", "cap", "12:45"],
    ["clock matching only the missing target", en + ec + ", then take 4 tablets at 16:00 for 2 days", "tab", "16:00"]
  ] as const)("preserves a true following clock without guessing its phase onset: %s", (_label, source, unit, clock) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toContain("16:00");
    for (const dosage of views(parsed)) {
      const administrations = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const pending = administrations.filter(a => a.provisionalSchedule);
      expect(pending).toHaveLength(1);
      expect(pending[0].schedule).toBeUndefined();
      expect(pending[0].amounts?.[0]?.quantity).toMatchObject({value: 4, unit});
      expect(pending[0].provisionalSchedule?.recurrence).toMatchObject({
        clocks: [clock + ":00"], courseLength: {value: 2}
      });
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(x => [x.time.slice(0,16), x.administration.amounts?.[0]?.quantity?.value])).toEqual(openings(10, 2));
      let code: unknown;
      try { calculateTotalUnits({ ...query, dosage }); } catch (e) { code = (e as {code?: string}).code; }
      expect(code).toBe("timing-required");
    }
  });

  it("does not end week one when a separately dated sentence falls inside it", () => {
    const dated = ed.replace("January 25", "January 6");
    const separate = parseSig(en + ec + dated.replace(", then take", ". Take"));
    const ordered = parseSig(en + ec + dated);
    const extra = ["2027-01-06T12:45", 4];
    const week = openings(10, 2);
    const all = [...week.slice(0, 5), extra, ...week.slice(5)];
    for (const [parsed, expected] of [[separate, all], [ordered, all.slice(0, 6)]] as const) {
      expect(parsed.meta.leftoverText).toContain("3 tablets");
      for (const dosage of views(parsed)) {
        expect(nextDueDosesDetailed(dosage, query).map(x => [x.time.slice(0, 16), x.administration.amounts?.[0]?.quantity?.value]))
          .toEqual(expected);
      }
    }
  });
});
