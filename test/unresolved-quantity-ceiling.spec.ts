import { describe, expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const fresh = <T>(item: T): T => JSON.parse(JSON.stringify(item));
const provider: ParseOptions = { instructionActionMap: { deliver: {
  ...getMedicationInstructionAction("give")!, code: "deliver", display: "Deliver", aliases: ["deliver"]
} } };

function read(source: string, phrase: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.shortText).toContain(phrase);
  expect(parsed.longText).toContain(phrase);
  expect(parsed.meta.leftoverText).toContain(phrase);
  const views = [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
  return views.map(view => {
    const course = importCanonicalCourse(view), members: typeof course.stages[0]["administrations"] = [];
    for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
    const restricted = members[0];
    expect(restricted.safety?.requiresReview).toBe(true);
    expect(restricted.limits).toHaveLength(1);
    expect(restricted.limits?.[0]).toMatchObject({ text: phrase, valueAsText: "quantity" });
    expect(restricted.limits?.[0].amount).toBeUndefined();
    expect(restricted.limits?.[0].period).toBeUndefined();
    expect(restricted.amounts?.[0]?.rateRatio).toBeUndefined();
    expect(restricted.amounts?.[0]?.rate).toBeUndefined();
    expect(restricted.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(restricted.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    return members;
  });
}

describe("a quantity ceiling with an unresolved time relationship", () => {
  it.each([
    ["Deliver 3 mL, maximum 8 mL for 2 hours", "maximum 8 mL for 2 hours", 3, provider],
    ["ให้ยา 2 มล., สูงสุด 10 มล. เป็นเวลา 1 ชั่วโมง", "สูงสุด 10 มล. เป็นเวลา 1 ชั่วโมง", 2, undefined]
  ] as const)("does not give the ceiling as a dose in %s", (source, phrase, value, options) => {
    for (const members of read(source, phrase, options)) {
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit: "mL" });
    }
  });
  it("retains the original recurrence rather than the maximum's duration", () => {
    for (const members of read("Give 5 mL every 2 hours, maximum 10 mL for 1 hour", "maximum 10 mL for 1 hour")) {
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
    }
  });
  it("does not turn a standalone safety statement into a medication dose or course", () => {
    const phrase = "maximum 10 mL for 1 hour";
    for (const members of read(phrase, phrase)) {
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      expect(members[0].schedule?.recurrence?.period).toBeUndefined();
    }
  });
  it("preserves a directly governed comparative infusion, which is not a separate ceiling", () => {
    const parsed = parseSig("Give no more than 10 mL IV over 1 hour");
    for (const view of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL", comparator: "<=" });
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(member.safety?.requiresReview).not.toBe(true);
    }
  });
  it("preserves the first measured dose and the separate later medication", () => {
    const phrase = "maximum 10 mL for 1 hour";
    for (const m of read("Give 2 mL, " + phrase + ". Take 1 tablet daily.", phrase)) {
      expect(m).toHaveLength(2);
      expect(m[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(m[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m[1].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d" });
      expect(m[1].limits?.length ?? 0).toBe(0);
    }
  });
});
