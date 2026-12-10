import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z", timeZone: "UTC", limit: 5 };
const followUp = "Repeat every 5 minutes if needed, up to 3 doses.";
function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("repeat occurrence limit", () => {
  it.each(["Place 1 tablet under the tongue as needed for chest pain", "Take 1 tablet PRN pain",
    "1 tab SL PRN chest pain", "Suck 1 tablet sublingually as needed for chest pain"])(
    "shares an interval with an explicit PRN antecedent, preserving its indication for %s", prefix => {
      const source = prefix + ". " + followUp;
      const sign = parseClauseSign(source);
      expect(sign.synsem.head.schedule).toMatchObject({ period: 5, periodUnit: "min", countMax: 3 });
      expect(sign.synsem.valence.prn?.reasonText).toBe(prefix.includes("chest") ? "chest pain" : "pain");
      for (const input of views(source)) {
        const course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts).toHaveLength(1);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.asNeeded).toBe(true);
        expect(member.schedule?.recurrence).toMatchObject({ period: 5, periodUnit: "min", countMax: 3 });
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions[0].predicate.lemma).toBe("repeat");
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", text: "if needed",
          toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" }) }));
        expect(nextDueDoses(input, query)).toHaveLength(3);
        expect(nextDueDoses(input, { ...query, priorCount: 2 })).toHaveLength(1);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th.match(/ทุก 5 นาที/g)).toHaveLength(1);
        expect(th).toContain("ทำซ้ำถ้าจำเป็น");
      }
    });

  it.each(["Take 1 tablet. ", "Inject 1 mL. ", ""])("keeps the interval local without a prior PRN in %s", prefix => {
    const source = prefix + followUp;
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.schedule?.recurrence?.countMax).toBe(3);
      expect(member.schedule?.recurrence?.period).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const time = member.syntax?.instructionGraph?.actions[0].args[0];
      expect(time).toMatchObject({ role: "time", normalized: "recurrence-interval", quantity: { value: 5, unit: "min" } });
      expect(source.slice(time!.span!.start, time!.span!.end)).toBe("every 5 minutes");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ทำซ้ำทุก 5 นาทีถ้าจำเป็น");
      expect(nextDueDoses(input, query)).toEqual([]);
      if (prefix) expect(member.amounts?.[0].quantity?.value).toBe(1);
      else {
        expect(member.amounts?.[0]?.quantity).toBeUndefined();
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" })).toThrow();
      }
    }
  });

  it("retains a comparative dose selected by its own explicit head", () => {
    const sign = parseClauseSign("Take up to 3 doses");
    expect(sign.synsem.head.dose).toMatchObject({ value: 3, unit: "dose", comparator: "<=" });
    expect(sign.synsem.head.schedule?.countMax).toBeUndefined();
  });

  it("keeps a second measured administration", () => {
    const parsed = parseSig("Take 1 tablet PRN pain. Repeat 2 tablets if needed.");
    expect(parsed.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
  });
});
