import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: "d" as const
};

function views(parsed: ReturnType<typeof parseSig>) {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  return [
    fresh(parsed.meta.canonical.course), fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course))
  ];
}

it("keeps a procedural duration and its recurrence before an independently timed tablet", () => {
  for (const [source, minutes, local, frequency] of [
    ["Leave on for 5 minutes twice daily then take 1 tablet daily", 5, "BID", 1],
    ["Leave on for 5 minutes twice daily, then take 1 tablet daily", 5, "BID", 1],
    ["ทิ้งไว้ 5 นาทีวันละสองครั้งแล้วรับประทาน 1 เม็ดวันละครั้ง", 5, "BID", 1],
    ["Leave on for 10 minutes once daily then take 1 tablet twice daily", 10, "QD", 2]
  ] as const) {
    const parsed = parseSig(source), before = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "leave" },
        args: [
          { role: "duration", quantity: { value: minutes, unit: "min" } },
          { role: "time", normalized: local }
        ]
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "then", administrationTarget: true }));
      expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, {
        ...week,
        frequencyDefaults: {
          byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
          byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
        }
      })).toEqual(["2027-01-04T08:00:00+00:00",
        frequency === 1 ? "2027-01-05T08:00:00+00:00" : "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({
        totalUnits: frequency * 7, unit: "tab", quantityKind: "scheduled"
      });
    }
    expect(JSON.stringify(parsed)).toBe(before);
  }
});

it("retains the liquid medication frequency and both local instructions in each language", () => {
  for (const input of views(parseSig("Leave on for 5 minutes twice daily then take 5 mL once daily"))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Leave on for 5 minutes twice daily; then take 5 mL orally once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ทิ้งไว้ 5 นาทีวันละ 2 ครั้ง จากนั้นรับประทานครั้งละ 5 มิลลิลิตร วันละครั้ง.");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("retains the conditional maximum when the predicate precedes the complete sequence", () => {
  const parsed = parseSig("If dizzy, leave on for 5 minutes twice daily then take 1 tablet daily");
  for (const input of views(parsed)) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/twice daily.*then take 1 tablet orally once daily.*dizziness/);
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({
      totalUnits: 7, unit: "tab", quantityKind: "maximum"
    });
  }
});

it("does not transfer a procedure frequency to a subsequent untimed tablet", () => {
  for (const source of ["Leave on for 5 minutes twice daily then take 1 tablet",
    "Dissolve well twice daily then take 1 tablet"]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "time", normalized: "BID" }));
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(input, week)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...week }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("retains a real measured preparation and its cadence when the administration uses it", () => {
  for (const source of ["Mix 1 sachet twice daily then drink",
    "Mix 1 sachet in 30 mL water twice daily then drink"]) {
    for (const input of views(parseSig(source))) {
      expect(nextDueDoses(input, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({
        totalUnits: 14, unit: "sachet", quantityKind: "scheduled"
      });
    }
  }
});
