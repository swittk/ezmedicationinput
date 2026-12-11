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

describe("elapsed Repeat reference to the preceding administration", () => {
  it.each([
    ["Take 1 tablet now and then repeat after 6 hours if needed.", "after", 6, undefined],
    ["Take 1 tablet now, and then repeat in 6 hours if pain persists.", "in", 6, undefined],
    ["Take 1 tablet now. Repeat in 6 hours if needed.", "in", 6, undefined],
    ["Take 1 tablet now and repeat after 6 hours if needed", "after", 6, undefined],
    ["Take 1 tablet now repeat after 6 hours if needed", "after", 6, undefined],
    ["1 tablet now then repeat after 6 hours if needed", "after", 6, undefined],
    ["กิน 1 เม็ดทันที แล้วกินซ้ำหลัง 2 ชั่วโมงถ้ายังปวดไมเกรน", "after", 2, undefined],
    ["Take 1 tablet now then repeat after 6 hours if needed, up to 3 doses.", "after", 6, 3],
    ["Take 1 tablet now then repeat in 6 hours if needed up to 2 doses.", "in", 6, 2]
  ] as const)("keeps the initial dose and its unresolved conditional follow-up in %s", (source, relation, value, cap) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" }, relation,
        args: [{ role: "duration", quantity: { value, unit: "h" }, relation }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required", message: expect.stringContaining("relative follow-up dose") }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().split("repeat " + relation + " " + value + " hours")).toHaveLength(2);
      expect(th.split("ทำซ้ำ" + (relation === "in" ? "ในอีก " : "หลัง ") + value + " ชั่วโมง")).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an authored second quantity on the conditional IN interval", () => {
    for (const input of views("Take 1 tablet now then repeat 2 tablets in 6 hours if needed")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "duration", relation: "in", quantity: { value: 6, unit: "h" } }
      ]);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
    }
  });

  it.each(["do not repeat after 6 hours", "repeat test after 6 hours", "rinse mouth then repeat after 6 hours"])(
    "does not borrow the medication for %s", action => {
      for (const input of views("Take 1 tablet now then " + action + " if needed")) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.unresolvedFollowUpDose).not.toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    });

  it("respects the registered operation and preserves an uncoded condition", () => {
    const source = "Take 1 tablet now then retake after 2 hours if Zorbix flares";
    for (const semanticClass of ["repeat", "test"]) {
      const options = { instructionActionMap: { retake: { code: "retry", display: "Retake",
        semanticClass, procedural: true, realizer: "relation-duration" as const } } };
      for (const input of views(source, options)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions[0].predicate.lemma).toBe("retry");
        const condition = graph?.relations?.find(edge => edge.kind === "if")?.condition;
        expect(condition?.text).toBe("Zorbix flares");
        expect(condition?.coding).toBeUndefined();
        expect(!!member.unresolvedFollowUpDose).toBe(semanticClass === "repeat");
      }
    }
  });

  it("retains a total bound on an explicit PRN antecedent", () => {
    for (const input of views("Take 1 tablet at onset of migraine repeat after 2h if needed no more than 2 times")) {
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
        totalUnits: 2, quantityKind: "maximum", unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
});
