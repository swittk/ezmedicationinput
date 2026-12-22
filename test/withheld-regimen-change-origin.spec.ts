import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, EventTiming, FhirPeriodUnit,
  importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 40,
  durationValue: 21, durationUnit: FhirPeriodUnit.Day,
  eventClock: { [EventTiming.Breakfast]: "08:00", [EventTiming.Lunch]: "12:00", [EventTiming.Dinner]: "18:30" },
  mealOffsets: { [EventTiming["Before Breakfast"]]: -30, [EventTiming["Before Dinner"]]: -30 } };
const positive = "Take 2 tablets at 12:00 for 2 days. ";
const prohibited = "Do not take 1 tablet before breakfast and dinner for 7 days";
const attempted = (target: string) => ", then reduce only the " + target + " dose to half a tablet for 7 days.";
const thai = "รับประทาน 2 เม็ด เวลา 12:00 เป็นเวลา 2 วัน. ห้ามรับประทาน 1 เม็ด ก่อนอาหารเช้าและเย็น เป็นเวลา 7 วัน";
const views = (s: string) => {
  const p = parseSig(s);
  return { p, fresh: [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v))) };
};

it.each([
  [positive + prohibited + attempted("lunch"), "lunch", 2, "tab"],
  [positive + prohibited + attempted("dinner"), "dinner", 2, "tab"],
  [positive.replace("2 tablets", "1 tablet") + prohibited + attempted("lunch"), "lunch", 1, "tab"],
  [positive.replace("tablets", "capsules") + prohibited + attempted("dinner"), "dinner", 2, "cap"],
  [thai + " จากนั้นลดเฉพาะมื้อเที่ยงเหลือครึ่งเม็ดต่ออีก 7 วัน.", "เที่ยง", 2, "tab"],
  [thai + " จากนั้นลดเฉพาะมื้อเย็นเหลือครึ่งเม็ดต่ออีก 7 วัน.", "เย็น", 2, "tab"]
] as const)("a prohibition is not a positive dose source for a named change: %s", (s, word, amount, unit) => {
  const { p, fresh } = views(s);
  expect(p.meta.leftoverText).toContain(word);
  for (const w of fresh) {
    const rows = importCanonicalCourse(w).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    const warnings = row.syntax?.instructionGraph?.actions.filter(a => a.polarity === AdvicePolarity.Negate);
    expect(warnings).toHaveLength(1);
    expect(warnings![0].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.text).toContain(word);
    const due = nextDueDosesDetailed(w, query);
    expect(due.map(d => [d.time.slice(0,16), d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2026-11-02T12:00",amount],["2026-11-03T12:00",amount]]);
    expect(calculateTotalUnits({ dosage: w, ...query })).toMatchObject({ totalUnits: 2 * amount, unit });
  }
});

it.each([", then take half a tablet at lunch for 7 days.", ". Take half a tablet at lunch for 7 days."])(
  "preserves a separately authored affirmative dose following the same prohibition: %s", positiveDose => {
    const { p, fresh } = views(positive + prohibited + positiveDose);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const w of fresh) {
      const due = nextDueDosesDetailed(w, query);
      expect(due.filter(d => d.administration.amounts?.[0]?.quantity?.value === 0.5)).toHaveLength(7);
      expect(due.filter(d => d.administration.amounts?.[0]?.quantity?.value === 2)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: w, ...query }).totalUnits).toBe(7.5);
    }
  });

it.each([["at lunch", "lunch"], ["at 12:00", "12:00"]] as const)(
  "keeps a genuinely granted %s position eligible despite the later warning", (standing, selected) => {
    const { p, fresh } = views(positive.replace("at 12:00", standing) + prohibited + attempted(selected));
    expect(p.meta.leftoverText).toBeFalsy();
    for (const dosage of fresh) {
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value))
        .toEqual([2, 2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(7.5);
    }
  });
