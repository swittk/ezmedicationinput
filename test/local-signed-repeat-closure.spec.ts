import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

describe("a measured Repeat after its locally qualified prohibition", () => {
  it.each([
    ["Do not take 1 tablet when needed repeat 2 tablets every 6 hours.", "2 tablets"],
    ["ห้ามกิน 1 เม็ด เมื่อจำเป็น กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง.", "2 เม็ด"]
  ])("retains both authored Actions without turning the Repeat into treatment: %s", (source, amount) => {
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext),
      structuredClone(toFhirR5Dosages(projected.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule).toBeUndefined();
      expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "state", wording: { conceptId: "needed" } }
      });
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "take" }, polarity: "negate", args: [{ role: "amount", quantity: { value: 1 } }] },
        { predicate: { semanticClass: "repeat" }, args: [{ text: amount }, { role: "time", normalized: "Q6H" }] }
      ]);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "when", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
      }));
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC" })).toEqual([]);
    }
  });
});
