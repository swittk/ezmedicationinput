import { expect, it } from "vitest";
import { AdviceRelation, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const base = "Gargle 10 mL for 30 seconds twice daily before 8 am or 8 pm";
const source = base + ", then spit out.";
const start = "2027-01-01T00:00:00Z";
const query = (pair: string[]) => ({ from: start, orderedAt: start, timeZone: "UTC", limit: 2,
  durationValue: 5, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { BID: pair }, byFrequency: { "freq:2/d": pair } } });

type Row = { text: string; tail: string; options?: ParseOptions };
it.each<Row>([
  { text: source, tail: "spit" },
  { text: source.replace("or 8 pm", "or before 8 pm"), tail: "spit" },
  { text: base + ". Then wash hands.", tail: "wash" },
  { text: "กลั้วคอ 10 มล. นาน 30 วินาที วันละ 2 ครั้ง ก่อน 08:00 หรือ 20:00 แล้วบ้วนทิ้ง", tail: "spit" },
  { text: source.replace("10 mL", "10 lumets"), tail: "spit", options: { unitMap: { lumets: "mL" } } }
])("the original $tail stays outside the one procedure's two clock limits: $text", row => {
  const p = parseSig(row.text, row.options);
  for (const parsed of [p, ...(["en", "th"] as const).map(locale =>
    parseSig(formatSig(p.fhirNext, "long", { locale, realizationMode: "normalized" }), row.options))]) {
    for (const order of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
        toFhirR5Dosages(structuredClone(parsed.fhirNext))]) {
      const dosage = structuredClone(order), course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const only = course.stages[0].administrations[0];
      expect(only.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(only.choice).toBeUndefined();
      expect(only.schedule?.recurrence?.clocks).toBeUndefined();
      const graph = only.syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["gargle", row.tail]);
      expect(graph.actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00" }, { relation: AdviceRelation.Before, time: "20:00:00" }]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "duration",
        quantity: expect.objectContaining({ value: 30, unit: "s" }) }));
      expect(graph.actions[1].args.some(a => a.role === "amount" || a.role === "time")).toBe(false);
      const valid = query(["07:00", "19:00"]), invalid = query(["07:00", "20:00"]);
      expect(nextDueDosesDetailed(dosage, valid).map(d => d.time.slice(11,16))).toEqual(["07:00", "19:00"]);
      expect(calculateTotalUnits({ dosage, ...valid }).totalUnits).toBe(100);
      expect(() => nextDueDosesDetailed(dosage, invalid)).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("an explicitly negated measured procedure never supplies its nominal rinse volume", () => {
  const p = parseSig("Do not " + source.toLowerCase());
  for (const order of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const dosage = structuredClone(order);
    expect(nextDueDosesDetailed(dosage, query(["07:00", "19:00"]))).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query(["07:00", "19:00"]) })).toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});
