import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

describe("position advice beside a conditional hold", () => {
  const query = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z", timeZone: "UTC",
    durationValue: 2, durationUnit: "d" as const, limit: 2, evaluateCondition: () => false };
  const clinic: ParseOptions = { instructionActionMap: { "sit down": { code: "clinic-seat",
    display: "Sit down", i18n: { th: "นั่งลง" }, semanticClass: "procedure", procedural: false,
    safetyScopeTarget: true } } };
  it.each([
    ["Take 1 tablet daily. If dizzy, skip this dose and sit down for 5 minutes.", "sit-down", true],
    ["กิน 1 เม็ด ทุกวัน ถ้าเวียนหัวงดยา และ นั่งลง", "sit-down", true],
    ["Take 1 tablet daily. If dizzy, skip this dose and sit down.", "clinic-seat", true],
    ["Take 1 tablet daily. If dizzy, skip this dose or sit down.", "sit-down", false]
  ] as const)("retains separate actions and their actual joint scope in %s", (source, lemma, required) => {
    const options = lemma === "clinic-seat" ? clinic : undefined;
    const p = parseSig(source, options);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const m = members[0], graph = m.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["withhold-administration", lemma]);
      expect(graph.relations?.map(r => [r.kind, r.toActionIndex])).toEqual([["if", 0], ["if", 1]]);
      expect(m.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      const thai = formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("นั่งลง");
      if (source.includes("5 minutes")) {
        expect(graph.actions[1].args).toMatchObject([{ role: "duration", text: "for 5 minutes" }]);
        expect(thai).toContain("5 นาที");
      }
      if (required) {
        expect(m.predicate?.kind).toBe("not");
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(0);
      } else {
        expect(m.predicate).toBeUndefined();
        expect(m.conditionAllocationUnresolved).toBe(true);
        expect(thai).toContain("หรือ");
        expect(() => calculateTotalUnits({ dosage: input, ...query }))
          .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["the next dose", "the blue tablet", "unknown stuff"])("does not drop an unresolved object %s", tail => {
    const p = parseSig("Take 1 tablet daily. If dizzy, skip this dose and " + tail + ".");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.predicate).toBeUndefined();
      expect(m.conditionAllocationUnresolved).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(tail);
      expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });
});
