import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, FhirPeriodUnit } from "../src/types";

const en = "Take 1 tablet morning and at bedtime for 7 days; withhold the bedtime dose on ";
const th = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอน";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" }, limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

describe("a complete dose slot beside a separate weekday phrase", () => {
  it.each([
    [en + "Monday and Wednesday", "th", "งดการให้ยามื้อก่อนนอนเมื่อวันจันทร์ และ วันพุธ"],
    [en + "Wednesday and Monday", "th", "งดการให้ยามื้อก่อนนอนเมื่อวันพุธ และ วันจันทร์"],
    [th + "วันจันทร์และวันพุธ", "en", "withhold the bedtime dose on Monday and Wednesday"],
    [th + "วันพุธและวันจันทร์", "en", "withhold the bedtime dose on Wednesday and Monday"]
  ])("translates the whole action in authored order for %s", (source, locale, warning) => {
    const p = parseSig(source);
    for (const view of views(p)) {
      const input = structuredClone(view);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].excludedWeekdays).toBeUndefined();
      const frame = members[1].syntax?.instructionGraph?.actions[0];
      expect(frame?.args).toMatchObject([
        { role: "object", conceptId: "medication-dose", i18n: { en: "the bedtime dose", th: "ยามื้อก่อนนอน" } },
        { role: "time", relation: "on" }
      ]);
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label.toLowerCase().split(warning.toLowerCase())).toHaveLength(2);
      expect(hasUntranslatedText(input, locale)).toBe(false);
      const due = nextDueDoses(input, query);
      expect(due.filter(d => d.includes("T08:00:00"))).toHaveLength(7);
      expect(due.filter(d => d.includes("T22:00:00")).map(d => d.substring(0, 10)))
        .toEqual(["2027-01-05", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(12);
      expect(input).toStrictEqual(view);
    }
  });

  it.each([[en + "Monday or Wednesday", "Monday or Wednesday"],
    [th + "วันจันทร์หรือวันพุธ", "วันจันทร์หรือวันพุธ"]])("keeps the choice in %s", (source, choice) => {
    for (const view of views(parseSig(source))) {
      const input = structuredClone(view);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.excludedWeekdays).toBeUndefined();
      const time = member.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "time");
      expect(time?.text).toBe(choice);
      expect(time?.i18n).toBeUndefined();
      expect(input).toStrictEqual(view);
    }
  });

  it("leaves an exact registered object in control of its wording", () => {
    const p = parseSig(en + "Monday and Wednesday", { instructionConceptMap: {
      "the bedtime dose": { code: "clinic-slot", role: AdviceArgumentRole.Object, display: "Clinic slot",
        aliases: ["the bedtime dose"], i18n: { th: "มื้อพิเศษ" } }
    } });
    for (const view of views(p)) {
      const input = structuredClone(view);
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("มื้อพิเศษ");
      expect(text).not.toContain("ยามื้อก่อนนอน");
      expect(input).toStrictEqual(view);
    }
  });

  it("preserves an unknown modifier instead of using a contained bedtime label", () => {
    const p = parseSig(en.replace("the bedtime", "the Zorbix bedtime") + "Monday and Wednesday");
    for (const view of views(p)) {
      const input = structuredClone(view);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("Zorbix");
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(input).toStrictEqual(view);
    }
  });
});
