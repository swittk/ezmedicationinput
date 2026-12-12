import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { HS: "22:00" }, durationValue: 7, durationUnit: "d" as const
};

function views(parsed: ReturnType<typeof parseSig>) {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  return [
    fresh(parsed.meta.canonical.course), fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course))
  ];
}

const clinic = {
  byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
  byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
};
const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
const untimed = expect.objectContaining({ code: "timing-required" });

function inspect(source: string) {
  const parsed = parseSig(source), initial = JSON.stringify(parsed);
  const results = views(parsed).map(input => {
    const original = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    const [procedure, medication] = members;
    expect(procedure.amounts).toBeUndefined();
    expect(procedure.schedule).toBeUndefined();
    expect(medication.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    const first = procedure.choice!, second = medication.choice!;
    expect(first.groupId).toEqual(second.groupId);
    expect(first.branchId).not.toEqual(second.branchId);
    expect(() => nextDueDoses(input, week)).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(unresolved);
    const local = { ...week, alternativeChoices: { [first.groupId]: first.branchId } };
    expect(nextDueDoses(input, local)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...local })).toThrowError(untimed);
    const selected = { ...week, alternativeChoices: { [second.groupId]: second.branchId } };
    const labels = (["en", "th"] as const).map(locale =>
      formatSig(input, "long", { locale, realizationMode: "normalized" }));
    expect(JSON.stringify(input)).toEqual(original);
    return { input, selected, medication, action: procedure.syntax?.instructionGraph?.actions[0], labels };
  });
  expect(JSON.stringify(parsed)).toEqual(initial);
  return results;
}

it("requires a choice between a timed procedure and a separately scheduled tablet", () => {
  for (const [source, minutes, local, daily] of [
    ["Leave on for 5 minutes twice daily or take 1 tablet daily", 5, "BID", 1],
    ["ทิ้งไว้ 5 นาทีวันละสองครั้งหรือรับประทาน 1 เม็ดวันละครั้ง", 5, "BID", 1],
    ["Leave on for 10 minutes once daily or take 1 tablet twice daily", 10, "QD", 2],
    ["Leave on for 5 minutes twice daily or take 1 tablet twice daily", 5, "BID", 2]
  ] as const) {
    for (const { input, selected, medication, action } of inspect(source)) {
      expect(action).toMatchObject({
        predicate: { lemma: "leave" },
        args: [
          { role: "duration", quantity: { value: minutes, unit: "min" } },
          { role: "time", normalized: local }
        ]
      });
      expect(medication.schedule?.recurrence).toMatchObject({ frequency: daily, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, ...selected })).toMatchObject({
        totalUnits: 7 * daily, unit: "tab", quantityKind: "scheduled"
      });
      expect(nextDueDoses(input, { ...selected, frequencyDefaults: clinic })).toEqual(["2027-01-04T08:00:00+00:00",
        daily === 1 ? "2027-01-05T08:00:00+00:00" : "2027-01-04T20:00:00+00:00"]);
    }
  }
});

it("keeps the tablet untimed when only the procedure has a recurrence", () => {
  for (const { input, selected, action, medication } of inspect("Leave on for 5 minutes twice daily or take 1 tablet")) {
    expect(action?.args).toMatchObject([{ role: "duration" }, { role: "time", normalized: "BID" }]);
    expect(medication.schedule?.recurrence).toBeUndefined();
    expect(nextDueDoses(input, selected)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...selected })).toThrowError(untimed);
  }
});

it("retains a trailing event and course only on the alternative administration", () => {
  for (const [source, event] of [
    ["Leave on for 5 minutes twice daily or take 1 tablet at bedtime", true],
    ["Leave on for 5 minutes twice daily or take 1 tablet daily for 7 days", false]
  ] as const) {
    for (const { input, selected, labels, medication } of inspect(source)) {
      expect(labels[0]).toContain("Choose one: Leave on for 5 minutes twice daily or Take 1 tablet");
      expect(labels[1]).toContain("เลือกอย่างใดอย่างหนึ่ง: ทิ้งไว้ 5 นาทีวันละ 2 ครั้ง หรือ รับประทาน");
      expect(medication.schedule?.recurrence).toMatchObject(event
        ? { anchors: ["HS"] } : { frequency: 1, courseLength: { value: 7 } });
      expect(nextDueDoses(input, { ...selected, frequencyDefaults: clinic })).toEqual(["2027-01-04", "2027-01-05"].map(day =>
        day + (event ? "T22:00:00+00:00" : "T08:00:00+00:00")));
      expect(calculateTotalUnits({ dosage: input, ...selected })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});

it("keeps a trailing timed procedure distinct even when its cadence equals the tablet cadence", () => {
  for (const [source, daily, lemma, minutes, local] of [
    ["Take 1 tablet daily or leave on for 5 minutes twice daily", 1, "leave", 5, "BID"],
    ["Take 1 tablet daily or lie down for 5 minutes twice daily", 1, "lie-down", 5, "BID"],
    ["Take 1 tablet twice daily or leave on for 5 minutes twice daily", 2, "leave", 5, "BID"],
    ["Take 1 tablet twice daily or leave on for 10 minutes once daily", 2, "leave", 10, "QD"],
    ["รับประทาน 1 เม็ดวันละครั้งหรือทิ้งไว้ 5 นาทีวันละสองครั้ง", 1, "leave", 5, "BID"]
  ] as const) {
    const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const original = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      const [tablet, procedure] = members;
      expect(tablet.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(tablet.schedule?.recurrence).toMatchObject({ frequency: daily, period: 1, periodUnit: "d" });
      expect(procedure.schedule).toBeUndefined();
      expect(procedure.amounts).toBeUndefined();
      expect(procedure.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma },
        args: [{ role: "duration", quantity: { value: minutes, unit: "min" } }, { role: "time", normalized: local }]
      });
      const a = tablet.choice!, b = procedure.choice!;
      expect(a.groupId).toBe(b.groupId);
      expect(a.branchId).not.toBe(b.branchId);
      expect(() => nextDueDoses(input, week)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(unresolved);
      const dose = { ...week, frequencyDefaults: clinic, alternativeChoices: { [a.groupId]: a.branchId } };
      const localOnly = { ...week, alternativeChoices: { [b.groupId]: b.branchId } };
      expect(nextDueDoses(input, dose)).toEqual(["2027-01-04T08:00:00+00:00",
        daily === 1 ? "2027-01-05T08:00:00+00:00" : "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...dose })).toMatchObject({
        totalUnits: 7 * daily, unit: "tab", quantityKind: "scheduled"
      });
      expect(nextDueDoses(input, localOnly)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...localOnly })).toThrowError(untimed);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(lemma === "leave" ? " or Leave on for " : " or Lie down ");
      expect(th).toContain(lemma === "leave" ? " หรือ ทิ้งไว้ " : " หรือ นอนราบ ");
      expect(JSON.stringify(input)).toBe(original);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  }
});

it("does not turn a procedure frequency into a schedule for an untimed tablet", () => {
  for (const input of views(parseSig("Take 1 tablet or leave on for 5 minutes twice daily"))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(() => nextDueDoses(input, week)).toThrowError(unresolved);
    for (const member of members) {
      const choice = member.choice!;
      const selected = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(nextDueDoses(input, selected)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...selected })).toThrowError(untimed);
    }
  }
});
