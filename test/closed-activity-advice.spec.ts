import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

describe("closed authored Activity retained on the measured instruction", () => {
  it.each([
    ["Take 1 tablet daily without breaking, crushing, or chewing for 7 days", 1, 1],
    ["Swallow 2 tablets twice daily without cutting, crushing, or chewing", 2, 2],
  ] as const)("keeps dose, cadence and subordinate Activity in strict formats: %s", (source, amount, frequency) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const saved = (value: unknown) => JSON.parse(JSON.stringify(value));
    for (const wire of [parsed.meta.canonical.course!, saved(toFhirR5Dosages(parsed.fhirNext)), saved(parsed.fhirNext)]) {
      const members = importCanonicalCourse(wire).stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity?.value).toBe(amount);
      expect(member.schedule?.recurrence?.frequency).toBe(frequency);
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(actions.flatMap(action => action.args)).toContainEqual(expect.objectContaining({
        role: "activity", relation: "without",
      }));
      expect(actions.map(action => action.predicate.lemma)).not.toEqual(expect.arrayContaining(["crush"]));
    }
  });
  it("does not give an independent following administration the earlier Activity", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 without breaking, crushing, or chewing. Take 1 tablet at 20:00");
    expect(parsed.meta.leftoverText).toBeFalsy();
    const due = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const result of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
      const members = importCanonicalCourse(result).stages[0].administrations;
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 1]);
      expect(members[1].syntax?.instructionGraph?.actions?.some(action => action.relation === "without")).toBeFalsy();
      expect(nextDueDoses(result, due)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    }
  });
});
