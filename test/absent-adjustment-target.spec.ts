import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 42,
  durationValue: 21, durationUnit: FhirPeriodUnit.Day,
  eventClock: { [EventTiming.Breakfast]: "08:00", [EventTiming.Dinner]: "18:30", [EventTiming.Lunch]: "12:00" },
  mealOffsets: { [EventTiming["Before Breakfast"]]: -30, [EventTiming["Before Dinner"]]: -30 } };

const meals = "Take 1 tablet before breakfast and dinner for 7 days, then reduce only the ";
const clocks = "Take 1 tablet at 08:00 and 20:00 for 7 days, then reduce only the ";
const finish = " dose to half a tablet for 7 days";
const thai = "รับประทาน 1 เม็ด ก่อนอาหารเช้าและเย็น เป็นเวลา 7 วัน จากนั้นลดเฉพาะมื้อเที่ยงเหลือครึ่งเม็ดต่ออีก 7 วัน";

it.each([
  [meals + "lunch" + finish + ".", "lunch", "07:30", "18:00"],
  [meals + "lunch" + finish, "lunch", "07:30", "18:00"],
  [thai + ".", "เที่ยง", "07:30", "18:00"], [thai, "เที่ยง", "07:30", "18:00"],
  [clocks + "12:00" + finish + ".", "12:00", "08:00", "20:00"]
])("a reduction cannot add a position that the measured phase never contained: %s", (source, target, first, last) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toContain(target);
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(original));
    const due = nextDueDosesDetailed(dosage, query);
    expect(due).toHaveLength(14);
    for (let i = 0; i < due.length; i++) {
      expect(due[i].time.slice(8,16)).toBe(String(2 + Math.floor(i / 2)).padStart(2, "0") + "T" + (i % 2 ? last : first));
      expect(due[i].administration.amounts?.[0].quantity?.value).toBe(1);
    }
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});

it.each([[meals + "dinner" + finish + ".", "18:00"], [clocks + "20:00" + finish + ".", "20:00"]])(
  "an existing target really can be changed: %s", (source, target) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(original));
      const due = nextDueDosesDetailed(dosage, query);
      expect(due).toHaveLength(28);
      expect(due.slice(14).map(v => v.administration.amounts?.[0].quantity?.value))
        .toEqual(due.slice(14).map(v => v.time.slice(11,16) === target ? 0.5 : 1));
      expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 24.5, unit: "tab" });
    }
  });

it.each(["tablets", "capsules"])("a prior independent noon prescription is not a lunch slot of the next prescription (%s)", unit => {
  const source = `Take 2 ${unit} at 12:00 for 2 days. ${meals}lunch${finish}.`;
  const p = parseSig(source);
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(original));
    let due: ReturnType<typeof nextDueDosesDetailed>;
    try { due = nextDueDosesDetailed(dosage, query); } catch (error) {
      // The previous public planner can leave the relative phase under review.
      // It must not turn an unresolved target into an additional daily dose.
      expect((error as Error).message).toBe("Unsupported R6 step RelativeTime: requires a treatment-start offset");
      continue;
    }
    expect(due).toHaveLength(16);
    for (const item of due) {
      const q = item.administration.amounts?.[0]?.quantity;
      const time = item.time.slice(11,16);
      expect(time === "12:00" && q?.value === 2 ||
        (time === "07:30" || time === "18:00") && q?.value === 1).toBe(true);
    }
  }
});
