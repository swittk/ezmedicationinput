import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4
};

function dosageViews(p: ReturnType<typeof parseSig>) {
  return [structuredClone(p.meta.canonical.course!), structuredClone(p.fhir),
    structuredClone(p.fhirNext), structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

const cases = [{
  locale: "en", guard: "if", firstUnit: "tab", secondUnit: "cap",
  written: (first: number, second: number) =>
    `Do not take ${first} ${first === 1 ? "tablet" : "tablets"} if dizzy. Do not take ${second} capsules every 6 hours.`
}, {
  locale: "th", guard: "when", firstUnit: "tab", secondUnit: "cap",
  written: (first: number, second: number) =>
    `ห้ามกิน ${first} เม็ด เมื่อจำเป็น. ห้ามกิน ${second} แคปซูลทุก 6 ชั่วโมง.`
}] as const;

it.each(cases)("keeps independently authored warnings with their own condition or cadence in $locale", c => {
  for (const pairs of [[[1, 2]], [[1, 5], [2, 6], [3, 7], [4, 8]]]) {
    const p = parseSig(pairs.map(([first, second]) => c.written(first, second)).join(" "), { locale: c.locale });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of dosageViews(p)) {
      const members = [];
      for (const stage of importCanonicalCourse(input).stages)
        for (const member of stage.administrations) members.push(member);
      expect(members).toHaveLength(2 * pairs.length);
      for (let i = 0; i < pairs.length; i++) {
        const [first, second] = [members[2 * i], members[2 * i + 1]];
        expect(first.amounts).toBeUndefined();
        expect(second.amounts).toBeUndefined();
        expect(first.schedule).toBeUndefined();
        expect(second.schedule).toBeUndefined();
        const firstGraph = first.syntax!.instructionGraph!, secondGraph = second.syntax!.instructionGraph!;
        expect(firstGraph.actions).toMatchObject([{
          polarity: "negate", args: [{ role: "amount", quantity: { value: pairs[i][0], unit: c.firstUnit } }]
        }]);
        expect(secondGraph.actions).toMatchObject([{
          polarity: "negate", args: [{ role: "amount", quantity: { value: pairs[i][1], unit: c.secondUnit } },
            { role: "time", normalized: "Q6H" }]
        }]);
        expect(firstGraph.relations).toContainEqual(expect.objectContaining({ kind: c.guard, toActionIndex: 0 }));
        expect(secondGraph.relations?.some(relation => relation.kind === "if" || relation.kind === "when") ?? false).toBe(false);
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) }));
    }
  }
});

it("does not capture an independently administered dose in a preceding warning", () => {
  const p = parseSig("Do not take 1 tablet if dizzy. Take 2 capsules at 08:00.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of dosageViews(p)) {
    const amounts = [];
    for (const stage of importCanonicalCourse(input).stages)
      for (const member of stage.administrations) if (member.amounts) amounts.push(...member.amounts);
    expect(amounts).toMatchObject([{ quantity: { value: 2, unit: "cap" } }]);
    const due = nextDueDoses(input, { ...query, evaluateCondition() { throw Error("unrelated warning"); } });
    expect(due.length).toBeGreaterThan(0);
    expect(due.every(time => time.includes("T08:00:00"))).toBe(true);
  }
});
