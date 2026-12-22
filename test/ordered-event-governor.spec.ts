import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const lead = "ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน";
const calendar = " วันจันทร์และวันพุธ";

it.each([
  { source: lead + calendar, total: 4 },
  { source: lead + calendar + " งดยามื้อก่อนนอนวันจันทร์", total: 3, typedBedtime: true },
  { source: lead + calendar + " งดยามื้อก่อนนอนถ้าชีพจร < 60", total: 4, typedBedtime: true },
  { source: lead, total: 14 }
])("keeps the bedtime relation on that time alone in $source", ({ source, total, typedBedtime }) => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext)]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    for (const m of course.stages[0].administrations) {
      const drink = m.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "drink");
      expect(drink).toBeDefined();
      expect(drink?.relation).toBeUndefined();
      const morning = drink?.args.find(a => a.text === "ตอนเช้า");
      expect(morning?.role).toBe("time");
      expect(morning?.relation).toBeUndefined();
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).not.toContain("before the morning");
    expect(en).toContain("in the morning");
    if (typedBedtime && !en.includes("at bedtime")) {
      expect(en).toMatch(/\bbefore sleep\b/u);
      const bedtime = course.stages[0].administrations.find(member => member.schedule?.recurrence?.anchors?.includes("HS"));
      const time = bedtime?.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "drink")?.args
        .find(argument => argument.role === "time" && argument.normalized === "HS");
      expect(bedtime?.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(bedtime?.schedule?.recurrence?.activityTiming ?? []).toEqual([]);
      expect(time).toMatchObject({ relation: "before", text: "นอน" });
      expect(time?.quantity).toBeUndefined();
      expect(source.slice(time!.span!.start, time!.span!.end)).toBe("นอน");
    } else expect(en).toContain("at bedtime");
    expect(th).not.toContain("ก่อนตอนเช้า");
    expect(th).toContain("ตอนเช้า");
    expect(th).toContain("ก่อนนอน");
    expect(calculateTotalUnits({ dosage: input, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
      durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" } }))
      .toMatchObject({ totalUnits: total, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});
