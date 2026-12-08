import { describe, expect, it } from "vitest";
import {
  AdvicePolarity, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse
} from "../src/index";

describe("prepared procedure support ownership", () => {
  it.each([
    { locale: "th", source: "เขย่าขวดก่อนใช้ เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร ผสมน้ำเล็กน้อยถูให้เกิดฟอง ทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น จากนั้นล้างด้วยน้ำสะอาด ใช้วันละ 2 ครั้ง เช้าเย็น (ห้ามสวนล้างช่องคลอด)." },
    { locale: "en", source: "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water; use twice daily in the morning in the evening. Do not douche the vagina" }
  ])("keeps the authored procedure and its measured support head in $locale", ({ source, locale }) => {
    const parsed = parseSig(source, { locale });
    const original = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const [member] = course.stages[0].administrations;
      expect(course.stages[0].administrations).toHaveLength(1);
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
        "shake", "pour", "mix", "rub", "clean", "rinse", "douche"
      ]);
      const ownership = graph.primaryOwnership!.dose!;
      const owner = graph.actions[ownership.actionIndex];
      expect(owner.predicate.lemma).toBe("pour");
      expect(owner.args[ownership.argumentIndex].quantity)
        .toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
      expect(graph.actions[6].polarity).toBe(AdvicePolarity.Negate);
      for (const action of graph.actions) {
        expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      }
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not douche the vagina");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ห้ามสวนล้างช่องคลอด");
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "19:00" } };
      expect(nextDueDoses(input, query).map(time => new Date(time).toISOString())).toEqual([
        "2027-01-01T08:00:00.000Z", "2027-01-01T19:00:00.000Z",
        "2027-01-02T08:00:00.000Z", "2027-01-02T19:00:00.000Z"
      ]);
      const due = nextDueDosesDetailed(input, query);
      expect(due).toHaveLength(4);
      for (const occurrence of due) {
        expect(occurrence.administration.amounts?.[0].range)
          .toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
      }
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "mL", quantityKind: "maximum" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
