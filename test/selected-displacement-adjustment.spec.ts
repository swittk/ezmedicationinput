import { it, expect } from "vitest";
import { AdviceArgumentRole, EventTiming, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const standing = "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days";
const change = ", then increase only the after-dinner dose to 2 tablets";
const end = " for 7 days";
const options: ParseOptions = { instructionConceptMap: {
  wardbell: { code: "wardbell", display: "Ward bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
  restbell: { code: "restbell", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
} };
const query = { orderedAt: "2027-01-01T00:00Z", from: "2027-01-08T00:00Z", limit: 2,
  timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const four = (text: string) => {
  const x = parseSig(text, options);
  return [x.meta.canonical.course!, x.fhir, x.fhirNext, toFhirR5Dosages(x.fhirNext)].map(v => fresh(v));
};

it.each([
  { text: standing + change + end, morning: 1, evening: 2 },
  { text: standing.replace("30 minutes or 1 hour", "30 นาที หรือ 1 ชั่วโมง") + change + end, morning: 1, evening: 2 },
  { text: standing + change.replace("after-dinner", "after-breakfast") + end, morning: 2, evening: 1 },
  { text: standing.replace("breakfast and dinner", "wardbell and restbell") + change + end, morning: 1, evening: 2 },
  { text: standing.replace("Take 1 tablet", "กิน 1 เม็ด") + change + " immediately after dinner" + end,
    morning: 1, evening: 2 }
])("keeps the choice attached to both original positions through the named replacement: $text", ({ text, morning, evening }) => {
  for (const dosage of four(text)) {
    const course = importCanonicalCourse(dosage), first = course.stages[0].administrations;
    expect(course.instruction).toBe(text);
    expect(first).toHaveLength(2);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const initial of first) {
      const choice = initial.choice!, offset = initial.schedule?.recurrence?.offset;
      const q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const hr = offset === 30 ? ["08:30","18:30"] : ["09:00","19:00"];
      if (text.indexOf("immediately") >= 0) hr[1] = "18:00";
      expect(nextDueDosesDetailed(dosage, q).map(d => [d.time.slice(11,16),
        d.administration.amounts?.[0]?.quantity?.value])).toEqual([[hr[0], morning], [hr[1], evening]]);
      expect(calculateTotalUnits({ dosage, ...q })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  }
});

it.each(["after-lunch", "before-dinner", "12:00"])("keeps the unselected %s target editable without adding a dose", name => {
  const text = standing + change.replace("after-dinner", name) + end;
  for (const dosage of four(text)) {
    const course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(text);
    for (const initial of course.stages[0].administrations) {
      const choice = initial.choice!, q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, q)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(0);
    }
  }
});

it("allows an explicitly headed independent prescription even without a matching prior clock", () => {
  for (const dosage of four(standing + ", then take 2 capsules at 20:00 for 7 days")) {
    const course = importCanonicalCourse(dosage);
    for (const initial of course.stages[0].administrations) {
      const choice = initial.choice!, q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDosesDetailed(dosage, q);
      expect(due.map(d => d.time.slice(11,16))).toEqual(["20:00", "20:00"]);
      expect(calculateTotalUnits({ dosage, ...q })).toMatchObject({ totalUnits: 14, unit: "cap" });
    }
  }
});

it("does not authorize a positive replacement from a prohibition", () => {
  for (const dosage of four(standing.replace("Take", "Do not take") + change + end))
    expect(nextDueDosesDetailed(dosage, { ...query, from: query.orderedAt })).toEqual([]);
});


it("keeps a preceding capsule at noon without treating it as a lunch tablet to replace", () => {
  const text = "Take 3 capsules at 12:00 for 2 days. " + standing + change.replace("after-dinner", "after-lunch") + end;
  for (const dosage of four(text)) {
    const course = importCanonicalCourse(dosage);
    const choice = course.stages[0].administrations.find(a => a.choice)!.choice!;
    const q = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
    expect(nextDueDosesDetailed(dosage, { ...q, from: query.orderedAt }).some(d => d.time.slice(11,16) === "12:00" &&
      d.administration.amounts?.[0]?.quantity?.value === 3 && d.administration.amounts[0].quantity.unit === "cap")).toBe(true);
    expect(nextDueDosesDetailed(dosage, q)).toEqual([]);
    expect(course.instruction).toBe(text);
  }
});

it("does not turn a restrictive measured guard into an unconditional dose", () => {
  const text = "Only if SBP < 90, " + standing.toLowerCase() + change + end;
  for (const dosage of four(text)) {
    const course = importCanonicalCourse(dosage), first = course.stages[0].administrations;
    expect(first).toHaveLength(2);
    for (const row of first) {
      expect(row.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 90 });
      const choice = row.choice!, q = { ...query, from: query.orderedAt,
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, { ...q, evaluateCondition: () => false })).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...q, evaluateCondition: () => false }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ dosage, ...q, evaluateCondition: () => true }).totalUnits).toBe(14);
    }
  }
});
