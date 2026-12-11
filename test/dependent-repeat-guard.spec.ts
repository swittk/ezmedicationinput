import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z", timeZone: "UTC",
  limit: 5, durationValue: 1, durationUnit: "d" as const };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

const start = "2026-10-21T01:00:00+00:00";
const head = "Take 1 tablet now then ";

describe("dependent Repeat guard and cadence", () => {
  it.each([
    [head + "if needed repeat after 6 hours", "after", 6, undefined],
    [head + "if needed, repeat in 6 hours", "in", 6, undefined],
    [head + "if pain persists repeat after 6 hours up to 3 doses", "after", 6, 3],
    [head + "if needed repeat after 2 hours, up to 3 doses.", "after", 2, 3],
    ["กิน 1 เม็ดทันที แล้วถ้ายังปวดให้กินซ้ำหลัง 2 ชั่วโมง", "after", 2, undefined],
    ["กิน 1 เม็ดทันที แล้วถ้าจำเป็นกินซ้ำหลัง 2 ชั่วโมง", "after", 2, undefined]
  ] as const)("keeps the initial dose outside the following predicate in %s", (source, relation, value, cap) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax?.instructionGraph;
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: "duration", relation, quantity: { value, unit: "h" } }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/immediately.*if .*repeat/i);
      expect(th).toMatch(/ทันที.*ถ้า.*ทำซ้ำ/);
      if (cap) {
        expect(en).toContain("up to " + cap + " doses");
        expect(th).toContain("ไม่เกิน " + cap + " ครั้ง");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "if needed repeat every 6 hours", "if pain persists repeat every 6 hours",
    "repeat every 6 hours if needed", "may repeat every 6 hours", "can repeat every 6 hours",
    "if needed may repeat every 6 hours"
  ])("does not give the initial dose the cadence in %s", tail => {
    for (const input of views(head + tail)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: "time", coding: { code: "Q6H" } }] }]);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/immediately.*repeat every 6 hours/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ทันที.*ทำซ้ำทุก 6 ชั่วโมง/);
    }
  });

  it.each(["may", "can", "should", "could", "might"])("keeps %s as modality on the elapsed follow-up", modal => {
    for (const input of views(head + modal + " repeat after 6 hours up to 3 doses")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.countMax).toBe(3);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ modality: modal,
        args: [{ role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }] }]);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each(["do not repeat every 6 hours", "may not repeat after 6 hours", "may cause nausea",
    "if needed repeat blood test after 6 hours", "if needed call clinic"])("does not count %s as medication", tail => {
    for (const input of views(head + tail)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).not.toBe(true);
      expect(nextDueDoses(input, query)).toEqual([start]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });

  it("resolves the registered head and keeps the unknown predicate on that head", () => {
    for (const semanticClass of ["repeat", "test"]) {
      const options = { instructionActionMap: { retake: { code: "retry", display: "Retake",
        semanticClass, procedural: true, realizer: "relation-duration" as const } } };
      for (const input of views(head + "if Zorbix flares retake after 2 hours", options)) {
        const m = importCanonicalCourse(input).stages[0].administrations[0], g = m.syntax?.instructionGraph;
        expect(m.asNeeded).not.toBe(true);
        expect(g?.actions[0].predicate.lemma).toBe("retry");
        expect(g?.relations?.find(edge => edge.kind === "if")?.condition?.text).toBe("Zorbix flares");
        expect(!!m.unresolvedFollowUpDose).toBe(semanticClass === "repeat");
        expect(nextDueDoses(input, query)).toEqual([start]);
      }
    }
  });
});
