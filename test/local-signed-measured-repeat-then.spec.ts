import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions } from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5 };

function views(source: string, options?: ParseOptions) {
  const original = parseSig(source, options).meta.canonical.course!;
  const wire = projectCanonicalCourse(original);
  return [original, structuredClone(wire.fhir), structuredClone(wire.fhirNext),
    structuredClone(toFhirR5Dosages(wire.fhirNext))];
}

describe("the authored Then carries a local measured Repeat and its own finite bound", () => {
  const retake = { instructionActionMap: { retake: { code: "retry", display: "Retake",
    semanticClass: "repeat", procedural: true, realizer: "relation-duration" } } } as const;
  it.each([
    ["Do not take 1 tablet when needed then repeat 2 tablets every 6 hours for 3 doses.", "2 tablets", "for 3 doses", { value: 3 }, "repeat", undefined],
    ["ห้ามกิน 1 เม็ด เมื่อจำเป็น แล้วกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง ไม่เกิน 3 ครั้ง.", "2 เม็ด", "up to 3 times", { value: 3, comparator: "<=" }, "repeat", undefined],
    ["Do not take 1 tablet when needed then retake 2 tablets every 6 hours for 3 doses.", "2 tablets", "for 3 doses", { value: 3 }, "retry", retake]
  ])("retains the original negative guard, measured nominal, interval and bound in %s", (source, object, bound, quantity, lemma, options) => {
    for (const input of views(source, options)) {
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const [member] = stages[0].administrations;
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "take" }, polarity: "negate", args: [{ role: "amount", quantity: { value: 1 } }] },
        { predicate: { semanticClass: "repeat", lemma }, args: [
          { role: "object", text: object }, { role: "time", normalized: "Q6H" },
          { role: "time", normalized: bound, quantity }
        ] }
      ]);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "when", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
      }));
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it.each([
    "Take 1 capsule now. Do not take 1 tablet when needed then repeat 2 tablets every 6 hours for 3 doses.",
    "Take 1 tablet now then repeat 2 tablets every 6 hours for 3 doses."
  ])("does not capture a Repeat with an actual earlier affirmative recipient in %s", source => {
    for (const input of views(source)) expect(nextDueDoses(input, query)).toHaveLength(4);
  });
});
