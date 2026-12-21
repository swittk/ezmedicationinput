import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions } from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5 };

function views(source: string, options?: ParseOptions) {
  const original = parseSig(source, options).meta.canonical.course!;
  const wire = projectCanonicalCourse(original);
  return [original, structuredClone(wire.fhir), structuredClone(wire.fhirNext),
    structuredClone(toFhirR5Dosages(wire.fhirNext))];
}

describe("a closed signed guard before a separately authored bare Repeat", () => {
  const retake = { instructionActionMap: { retake: { code: "retry", display: "Retake",
    semanticClass: "repeat", procedural: true, realizer: "relation-duration" } } } as const;

  it.each([
    ["Do not take 1 tablet if dizzy. Repeat every 6 hours for 2 days.", "repeat", undefined],
    ["Do not take 1 tablet if dizzy; repeat every 6 hours for 2 days.", "repeat", undefined],
    ["ห้ามกิน 1 เม็ดถ้าเวียนหัว. กินซ้ำทุก 6 ชั่วโมง เป็นเวลา 2 วัน.", "repeat", undefined],
    ["Do not take 1 tablet if dizzy. Retake every 6 hours for 2 days.", "retry", retake]
  ])("keeps the course on Repeat without creating a treatment in %s", (source, lemma, options) => {
    for (const view of views(source, options)) {
      const { stages } = importCanonicalCourse(view);
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const [row] = stages[0].administrations;
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.schedule).toBeUndefined();
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([
        { predicate: { lemma: "take" }, polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] },
        { predicate: { lemma, semanticClass: "repeat" }, args: [
          { role: "time", normalized: "Q6H" }, { role: "duration", quantity: { value: 2, unit: "d" } }
        ] }
      ]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(graph?.relations?.some(edge => edge.kind === "if" && edge.toActionIndex === 1)).toBe(false);
      expect(nextDueDoses(view, query)).toEqual([]);
    }
  });

  it("does not take away a real affirmative antecedent", () => {
    for (const view of views("Take 1 tablet now. Repeat every 6 hours for 2 days."))
      expect(nextDueDoses(view, query)).toHaveLength(5);
  });
});
