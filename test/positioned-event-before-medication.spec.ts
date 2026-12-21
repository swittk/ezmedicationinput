import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))];
}

it.each([
  ["Before breakfast, take 1 tablet at 08:00 daily for 2 days", "ACM", true],
  ["Before breakfast take 1 tablet at 08:00 daily for 2 days", "ACM", true],
  ["In the morning, take 1 tablet daily for 2 days", "MORN", false],
  ["After meals, take 1 tablet daily for 2 days", "PC", false],
  ["ก่อนอาหารเช้า, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน", "ACM", true]
] as const)("keeps the fronted event and measured occurrence together: %s", (source, anchor, hasClock) => {
  const start = "2027-01-01T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC",
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: [anchor], frequency: 1, period: 1,
      periodUnit: "d", courseLength: { value: 2 } });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(hasClock ? ["08:00:00"] : undefined);
    expect(rows[0].predicate).toBeUndefined();
    const due = nextDueDoses(input, { ...options, limit: 3 });
    expect(due.map(d => d.slice(0, 10))).toEqual(["2027-01-01", "2027-01-02"]);
    if (hasClock) expect(due.map(d => d.slice(11, 19))).toEqual(["08:00:00", "08:00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it.each(["Before breakfast. Take 1 tablet daily", "Before breakfast; take 1 tablet daily",
  "ก่อนอาหารเช้า; รับประทาน 1 เม็ด วันละ 1 ครั้ง"])("does not take a time from a separate sentence or clause: %s", source => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    const medication = rows.find(r => r.amounts?.[0].quantity?.unit === "tab");
    expect(medication?.amounts?.[0].quantity?.value).toBe(1);
    expect(medication?.schedule?.recurrence?.anchors).toBeUndefined();
  }
});

it("does not move an event selected by a preceding procedure onto the medication", () => {
  for (const input of views("Rinse the mouth before breakfast. Take 1 tablet daily for 2 days")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toContain("rinse");
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["ACM"]);
    expect(rows[1].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[1].schedule?.recurrence?.anchors).toBeUndefined();
  }
});

it("uses the declared timing of a fronted provider event rather than its spelling", () => {
  const parsed = parseSig("At wardbell, take 1 tablet daily", { instructionConceptMap: {
    "clinic bell": { display: "Clinic bell", aliases: ["wardbell"], code: "WARD_NOON",
      role: AdviceArgumentRole.Time, eventTiming: EventTiming.Noon }
  } });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
  }
});

it.each([2, 4, 8])("keeps each of %s independently timed medications, with or without the local comma", count => {
  const sentences: string[] = [];
  for (let i = 0; i < count; i++) sentences.push(i % 2
    ? "After meals take 2 tablets daily." : "Before breakfast, take 1 tablet daily.");
  const source = sentences.join(" ");
  expect(parseSig(source).meta.leftoverText).toBeFalsy();
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      expect(rows[i].amounts?.[0].quantity?.value).toBe(i % 2 ? 2 : 1);
      expect(rows[i].schedule?.recurrence?.anchors).toEqual([i % 2 ? "PC" : "ACM"]);
      expect(rows[i].predicate).toBeUndefined();
    }
  }
});
