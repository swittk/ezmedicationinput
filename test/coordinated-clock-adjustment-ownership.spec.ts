import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "Take 1 tablet at 08:30 and take 2 tablets at 20:30 for 7 days";
const change = ", then increase only the 16:00 dose to 3 tablets for 7 days";
const same = ", then take 4 tablets at the same times";
const thai = "รับประทาน 1 เม็ด เวลา 08:30 และรับประทาน 2 เม็ด เวลา 20:30 เป็นเวลา 7 วัน";
const changeTh = " จากนั้นเพิ่มเฉพาะมื้อ 16:00 เป็น 3 เม็ด เป็นเวลา 7 วัน";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationUnit: FhirPeriodUnit.Day, durationValue: 21, limit: 42 };

function freshViews(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v)) as typeof v);
}

describe("a change names a position of the independently measured clock pair", () => {
  it.each([
    ["English", first + change, "3 tablets", ""],
    ["English with a terminal period", first + change + ".", "3 tablets", ""],
    ["English with subsequent reference", first + change + same, "3 tablets", "4 tablets"],
    ["English with reference and period", first + change + same + ".", "3 tablets", "4 tablets"],
    ["Thai", thai + changeTh, "3 เม็ด", ""],
    ["Thai with subsequent reference", thai + changeTh + " จากนั้นรับประทาน 4 เม็ดเวลาเดิม", "3 เม็ด", "4 เม็ด"]
  ])("leaves an absent target editable without creating a third daily dose: %s", (_case, source, adjustment, tail) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toContain("16:00");
    expect(p.meta.leftoverText).toContain(adjustment);
    if (tail) expect(p.meta.leftoverText).toContain(tail);
    for (const dosage of freshViews(p)) {
      const authored = JSON.stringify(dosage);
      expect(authored).toContain(adjustment);
      if (tail) expect(authored).toContain(tail);
      const due = nextDueDosesDetailed(dosage, query);
      expect(due).toHaveLength(14);
      for (let i = 0; i < due.length; i++) {
        expect(due[i].time.slice(0, 16)).toBe("2027-01-" + String(4 + Math.floor(i / 2)).padStart(2, "0") +
          (i % 2 ? "T20:30" : "T08:30"));
        expect(due[i].administration.amounts?.[0]?.quantity).toMatchObject({ value: i % 2 ? 2 : 1, unit: "tab" });
      }
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });

  it.each([["English", first + change.replace("16:00", "08:30") + same, 56],
    ["Thai", thai + changeTh.replace("16:00", "08:30"), 0]] as const)(
    "can change the first clock without changing the other position: %s", (_case, source, final) => {
      for (const dosage of freshViews(parseSig(source))) {
        for (const [day, units] of [["04", 21], ["11", 35], ["18", final]] as const) {
          const q = { ...query, from: "2027-01-" + day + "T00:00:00Z", durationValue: 7, limit: 2 };
          expect(calculateTotalUnits({ ...q, dosage })).toMatchObject({ totalUnits: units });
          if (units) expect(nextDueDosesDetailed(dosage, q).map(d => [d.time.slice(11,16), d.administration.amounts?.[0].quantity?.value]))
            .toEqual([["08:30", day === "04" ? 1 : day === "11" ? 3 : 4], ["20:30", day === "18" ? 4 : 2]]);
        }
      }
    });

  it("an explicit Add really can introduce a new clock", () => {
    const source = first + ", then add 3 tablets at 16:00 for 7 days";
    const q = { ...query, from: "2027-01-11T00:00:00Z", durationValue: 7, limit: 3 };
    for (const dosage of freshViews(parseSig(source))) {
      expect(nextDueDosesDetailed(dosage, q).map(d => [d.time.slice(11,16), d.administration.amounts?.[0].quantity?.value]))
        .toEqual([["08:30", 1], ["16:00", 3], ["20:30", 2]]);
      expect(calculateTotalUnits({ ...q, dosage })).toMatchObject({ totalUnits: 42, unit: "tab" });
    }
  });
});
