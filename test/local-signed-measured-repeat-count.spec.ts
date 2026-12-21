import { describe, expect, it } from "vitest";
import {
  importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalAdministration
} from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5 };

function views(source: string) {
  const original = parseSig(source).meta.canonical.course!;
  const wire = projectCanonicalCourse(original);
  return [original, structuredClone(wire.fhir), structuredClone(wire.fhirNext),
    structuredClone(toFhirR5Dosages(wire.fhirNext))];
}

function administrations(input: Parameters<typeof importCanonicalCourse>[0]): CanonicalAdministration[] {
  const result: CanonicalAdministration[] = [];
  for (const stage of importCanonicalCourse(input).stages)
    for (const member of stage.administrations) result.push(member);
  return result;
}

describe("an authored measured Repeat after a prohibition has no invented dose", () => {
  it.each([
    ["Do not take 1 tablet when needed; repeat 2 tablets every 6 hours for 3 doses.", "2 tablets", "for 3 doses", { value: 3 }],
    ["Do not take 1 tablet when needed. Repeat 2 tablets every 6 hours for 3 doses.", "2 tablets", "for 3 doses", { value: 3 }],
    ["ห้ามกิน 1 เม็ด เมื่อจำเป็น; กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง ไม่เกิน 3 ครั้ง.", "2 เม็ด", "up to 3 times", { value: 3, comparator: "<=" }]
  ])("keeps the complete selected local Object, cadence and count in %s", (source, object, count, quantity) => {
    for (const input of views(source)) {
      const members = administrations(input);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "take" }, polarity: "negate", args: [{ role: "amount", quantity: { value: 1 } }] },
        { predicate: { semanticClass: "repeat" }, args: [
          { role: "object", text: object }, { role: "time", normalized: "Q6H" },
          { role: "time", normalized: count, quantity }
        ] }
      ]);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "when", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
      }));
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it.each([
    ["Take 1 capsule now. Do not take 1 tablet when needed; repeat 2 tablets every 6 hours for 3 doses.", 4],
    ["Take 1 tablet now then repeat 2 tablets every 6 hours for 3 doses.", 4],
    ["Do not take 1 tablet when needed; take 2 tablets every 6 hours for 3 doses.", 3]
  ])("does not remove an independently established medication in %s", (source, opportunities) => {
    for (const input of views(source)) {
      const members = administrations(input);
      expect(members.some(member => member.amounts?.some(amount => amount.quantity?.value === 2) &&
        member.schedule?.recurrence?.period === 6 && member.schedule.recurrence.count === 3)).toBe(true);
      expect(nextDueDoses(input, query)).toHaveLength(opportunities);
    }
  });
});
